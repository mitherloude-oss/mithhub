import { randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import type { InputEvent, MouseInputEvent, WebContents, WebContentsView } from 'electron';
import { gameSaveRule, readSaveFromStorage } from '../shared/game-saves';
import type { ControlBridgeMode } from '../shared/types';
import type { PanelManager } from './views';

/** Everything else changes a game or the hub, so 'read' mode refuses it. */
const READ_ROUTES = new Set(['GET /status', 'GET /telemetry', 'GET /screenshot', 'GET /save', 'POST /dom']);

class RequestError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

class BatchStepError extends RequestError {
  constructor(status: number, message: string, readonly stepIndex: number, readonly results: unknown[]) {
    super(status, message);
  }
}

async function readBody(request: IncomingMessage, maxBytes = 16_384): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > maxBytes) {
      request.resume();
      throw new RequestError(413, 'Corpo da requisição muito grande');
    }
    chunks.push(chunk);
  }

  let body: unknown;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new RequestError(400, 'JSON inválido');
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new RequestError(400, 'Envie um objeto JSON');
  }
  return body as Record<string, unknown>;
}

function numberField(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > 2_147_483_647) {
    throw new RequestError(400, `Valor inválido para ${field}`);
  }
  return Math.round(value);
}

function stringField(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new RequestError(400, `Valor inválido para ${field}`);
  }
  return value;
}

function integerField(value: unknown, field: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new RequestError(400, `${field} deve ser um inteiro entre ${min} e ${max}`);
  }
  return value;
}

function zoomField(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0.25 || value > 2) {
    throw new RequestError(400, 'zoomFactor inválido (0.25 a 2.0)');
  }
  return value;
}

const keyModifiers = new Set<string>([
  'shift', 'control', 'ctrl', 'alt', 'meta', 'command', 'cmd', 'isKeypad', 'isAutoRepeat',
  'capsLock', 'numLock', 'left', 'right',
]);

function inputModifiers(value: unknown): InputEvent['modifiers'] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || !value.every((modifier) => keyModifiers.has(modifier))) {
    throw new RequestError(400, 'Modificadores inválidos');
  }
  return value as InputEvent['modifiers'];
}

function clickOptions(body: Record<string, unknown>) {
  const button = body.button === undefined ? 'left' : body.button;
  const clickCount = body.clickCount === undefined ? 1 : body.clickCount;
  if ((button !== 'left' && button !== 'right') || (clickCount !== 1 && clickCount !== 2)) {
    throw new RequestError(400, 'Botão ou contagem de cliques inválidos');
  }
  return { button, clickCount, modifiers: inputModifiers(body.modifiers) } as const;
}

async function withDebugger<T>(contents: WebContents, operation: (debuggerClient: WebContents['debugger']) => Promise<T>): Promise<T> {
  const debuggerClient = contents.debugger;
  const attachedHere = !debuggerClient.isAttached();
  if (attachedHere) debuggerClient.attach('1.3');
  try {
    return await operation(debuggerClient);
  } finally {
    if (attachedHere && !contents.isDestroyed() && debuggerClient.isAttached()) debuggerClient.detach();
  }
}

async function withTimeout<T>(operation: Promise<T>, timeout: number, message: string): Promise<T> {
  const timer = new AbortController();
  try {
    return await Promise.race([
      operation,
      delay(timeout, undefined, { signal: timer.signal }).then(() => { throw new Error(message); }),
    ]);
  } finally {
    timer.abort();
  }
}

async function waitForDocument(contents: WebContents): Promise<void> {
  for (let attempt = 0; attempt < 100 && contents.isLoadingMainFrame(); attempt++) {
    await delay(50);
  }
  if (contents.isLoadingMainFrame()) {
    throw new RequestError(503, 'Painel ainda está carregando');
  }
}

async function waitForRender(contents: WebContents): Promise<void> {
  // Give page animation callbacks a frame to update, then let Chromium submit their paint.
  await withTimeout(contents.executeJavaScriptInIsolatedWorld(1001, [{
    code: 'new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))',
  }]), 2500, 'Tempo limite de renderização excedido');
}

async function capturePage(view: WebContentsView, contents: WebContents) {
  // A newly committed document can run animation callbacks before its surface is copyable.
  for (let attempt = 0; ; attempt++) {
    await waitForRender(contents);
    const { width, height } = view.getBounds();
    try {
      const image = await withTimeout(
        contents.capturePage(undefined, { stayHidden: true }), 2500, 'Tempo limite de captura excedido',
      );
      if (image.isEmpty()) throw new Error('PNG vazio');
      return { png: image.toPNG(), width, height };
    } catch (error) {
      if (attempt === 4 || contents.isDestroyed() || contents.isCrashed()) throw error;
    }
  }
}

type PageQuery =
  | { kind: 'snapshot'; filter?: string; selector?: string; limit: number }
  | { kind: 'match'; text: string; exact: boolean; index: number };

// This function is serialized into the renderer. Keep it self-contained and pass data as JSON.
function inspectDocument(query: PageQuery, zoomFactor: number) {
  const viewport = { width: innerWidth, height: innerHeight };
  const viewportRight = document.documentElement.clientWidth || viewport.width;
  const viewportBottom = document.documentElement.clientHeight || viewport.height;
  const root = document.body ?? document.documentElement;
  const normalize = (value: string | null | undefined) => (value ?? '').replace(/\s+/g, ' ').trim();
  const controls = 'button, a[href], input, select, textarea, label, summary, [role="button"], ' +
    '[role="link"], [role="tab"], [role="menuitem"], [draggable="true"], [onclick], [contenteditable="true"]';
  const labels = '[title], [aria-label], [data-tooltip]';
  const cells = 'td, th, [role="cell"], [role="gridcell"]';
  const renderedText = (element: Element) => normalize(
    element instanceof HTMLElement ? element.innerText : element.textContent,
  );
  const titleOf = (element: Element) => normalize(element.getAttribute('title') ?? element.getAttribute('data-tooltip'));
  const isDisabled = (element: Element) => element.matches(':disabled') || element.getAttribute('aria-disabled') === 'true';
  const styles = new Map<Element, CSSStyleDeclaration>();
  const styleOf = (element: Element) => {
    let style = styles.get(element);
    if (!style) {
      style = getComputedStyle(element);
      styles.set(element, style);
    }
    return style;
  };

  type Edges = { left: number; top: number; right: number; bottom: number };
  function visibleRect(rect: Edges, ancestor: Element | null, allowScroll = false, fixed = false) {
    let { left, top, right, bottom } = rect;
    let scrollsX = false;
    let scrollsY = false;
    if (!allowScroll) {
      left = Math.max(left, 0);
      top = Math.max(top, 0);
      right = Math.min(right, viewportRight);
      bottom = Math.min(bottom, viewportBottom);
    }
    for (let element = ancestor; element && right > left && bottom > top; element = element.parentElement) {
      const style = styleOf(element);
      if (style.opacity === '0' || style.contentVisibility === 'hidden') return null;
      if (element === document.documentElement || element === document.scrollingElement || style.display === 'contents') continue;
      const clipsX = style.overflowX !== 'visible';
      const clipsY = style.overflowY !== 'visible';
      const canScrollX = allowScroll && !fixed && clipsX && style.overflowX !== 'clip' && element.scrollWidth > element.clientWidth;
      const canScrollY = allowScroll && !fixed && clipsY && style.overflowY !== 'clip' && element.scrollHeight > element.clientHeight;
      const clipX = clipsX && !canScrollX;
      const clipY = clipsY && !canScrollY;
      scrollsX ||= canScrollX;
      scrollsY ||= canScrollY;
      fixed ||= style.position === 'fixed';
      if (!clipX && !clipY) continue;
      const bounds = element.getBoundingClientRect();
      const scaleX = element instanceof HTMLElement && element.offsetWidth ? bounds.width / element.offsetWidth : 1;
      const scaleY = element instanceof HTMLElement && element.offsetHeight ? bounds.height / element.offsetHeight : 1;
      if (clipX) {
        const edge = bounds.left + element.clientLeft * scaleX;
        left = Math.max(left, edge);
        right = Math.min(right, edge + element.clientWidth * scaleX);
      }
      if (clipY) {
        const edge = bounds.top + element.clientTop * scaleY;
        top = Math.max(top, edge);
        bottom = Math.min(bottom, edge + element.clientHeight * scaleY);
      }
    }
    if (allowScroll) {
      const page = document.scrollingElement;
      const pageScrollsX = !fixed && page && page.scrollWidth > viewportRight && styleOf(page).overflowX !== 'clip';
      const pageScrollsY = !fixed && page && page.scrollHeight > viewportBottom && styleOf(page).overflowY !== 'clip';
      if ((right <= 0 || left >= viewportRight) && !scrollsX && !pageScrollsX) return null;
      if ((bottom <= 0 || top >= viewportBottom) && !scrollsY && !pageScrollsY) return null;
    }
    return right > left && bottom > top ? { left, top, right, bottom } : null;
  }

  const elementRect = (element: Element, allowScroll = false) => {
    const style = styleOf(element);
    if (style.visibility !== 'visible' || style.opacity === '0' || style.contentVisibility === 'hidden') return null;
    return visibleRect(element.getBoundingClientRect(), element.parentElement, allowScroll, style.position === 'fixed');
  };
  const toInput = (value: number) => Math.round(value * zoomFactor);
  const inputRect = ({ left, top, right, bottom }: Edges) => ({
    x: toInput(left), y: toInput(top), width: toInput(right - left), height: toInput(bottom - top),
    cx: toInput((left + right) / 2), cy: toInput((top + bottom) / 2),
  });

  if (query.kind === 'match') {
    const needle = normalize(query.text).toLowerCase();
    const matches = (value: string) => query.exact ? value.toLowerCase() === needle : value.toLowerCase().includes(needle);
    const hitPoint = (element: Element, rect: Edges) => {
      const { cx: x, cy: y } = inputRect(rect);
      const hit = document.elementFromPoint(x / zoomFactor, y / zoomFactor);
      return hit && element.contains(hit) ? { x, y } : null;
    };
    const candidates = new Map<Element, { text: string; rank: number; rect: Edges | null }>();
    for (const element of root?.querySelectorAll('*') ?? []) {
      const interactive = element.matches(controls);
      const matchedLabel = matches(normalize(element.getAttribute('aria-label'))) || matches(titleOf(element));
      if ((!interactive && !matchedLabel && !matches(normalize(element.textContent))) || isDisabled(element)) continue;
      const style = styleOf(element);
      if (style.pointerEvents === 'none') continue;
      const rect = elementRect(element);
      if (rect ? !hitPoint(element, rect) : !elementRect(element, true)) continue;
      const visibleText = renderedText(element);
      if (!matchedLabel && !matches(visibleText)) continue;
      const rank = interactive ? 0 : style.cursor === 'pointer' ? 1 : 2;
      candidates.set(element, { text: visibleText || normalize(element.getAttribute('aria-label')) || titleOf(element), rank, rect });
    }

    const redundant = new Set<Element>();
    for (const [element, { rank }] of candidates) {
      for (let parent = element.parentElement; parent; parent = parent.parentElement) {
        const candidate = candidates.get(parent);
        if (!candidate) continue;
        if (candidate.rank === 0 && rank > 0) redundant.add(element);
        else if (rank <= candidate.rank) redundant.add(parent);
      }
    }
    const ordered = [...candidates].filter(([element]) => !redundant.has(element))
      .sort(([, first], [, second]) => first.rank - second.rank);
    const selected = ordered[query.index];
    if (!selected) return { kind: 'missing-match' as const, matchesCount: ordered.length };

    const [element, candidate] = selected;
    let rect = candidate.rect;
    if (!rect) {
      element.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
      rect = elementRect(element);
    }
    const point = rect && hitPoint(element, rect);
    if (!point) return { kind: 'missing-match' as const, matchesCount: ordered.length };
    return {
      kind: 'match' as const,
      matched: { tag: element.localName, text: candidate.text.slice(0, 120), ...point, matchesCount: ordered.length },
    };
  }

  let roots: Element[] = root ? [root] : [];
  if (query.selector !== undefined) {
    try {
      const selected = new Set(document.querySelectorAll(query.selector));
      roots = [...selected].filter((element) => {
        for (let parent = element.parentElement; parent; parent = parent.parentElement) {
          if (selected.has(parent)) return false;
        }
        return true;
      });
    } catch {
      return { kind: 'invalid-selector' as const };
    }
  }
  const filter = normalize(query.filter).toLowerCase();
  const includesFilter = (value: string) => value.toLowerCase().includes(filter);
  const text: string[] = [];
  const seen = new Set<string>();
  const encoder = new TextEncoder();
  let textBytes = 0;
  const range = document.createRange();
  let line: (Edges & { text: string }) | undefined;
  const textFull = () => text.length >= 250 || textBytes >= 16_384;
  const collectLine = () => {
    if (!line || !includesFilter(line.text) || textFull()) return;
    const value = line.text.slice(0, 512);
    if (seen.has(value)) return;
    const bytes = encoder.encode(value).length;
    if (textBytes + bytes > 16_384) return;
    seen.add(value);
    text.push(value);
    textBytes += bytes;
  };
  const addText = (value: string, rect: Edges) => {
    if (line && rect.top < line.bottom && rect.bottom > line.top && rect.left >= line.right - 1 && rect.left - line.right <= 24) {
      line.text += ` ${value}`;
      line.right = rect.right;
    } else {
      collectLine();
      line = { ...rect, text: value };
    }
  };
  function firstVisibleRect(parts: DOMRectList, parent: Element) {
    for (const part of Array.from(parts)) {
      const rect = visibleRect(part, parent);
      if (rect) return rect;
    }
    return null;
  }

  const elements = [];
  for (const scope of roots) {
    const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node && !textFull(); node = walker.nextNode()) {
      const parent = node.parentElement;
      const raw = node.nodeValue ?? '';
      const value = normalize(raw);
      if (!parent || !value || styleOf(parent).visibility !== 'visible') continue;
      range.selectNodeContents(node);
      const parts = range.getClientRects();
      const rect = firstVisibleRect(parts, parent);
      if (!rect) continue;
      if (parts.length <= 1) {
        addText(value, rect);
        continue;
      }
      // Wrapped text nodes can span several lines inside a clipped container.
      for (const { 0: word, index } of raw.matchAll(/\S+/g)) {
        if (textFull()) break;
        range.setStart(node, index);
        range.setEnd(node, index + word.length);
        const wordRect = firstVisibleRect(range.getClientRects(), parent);
        if (wordRect) addText(word, wordRect);
      }
    }
    collectLine();
    line = undefined;

    const elementWalker = document.createTreeWalker(scope, NodeFilter.SHOW_ELEMENT);
    for (let element: Element | null = scope; element && elements.length < query.limit;
      element = elementWalker.nextNode() as Element | null) {
      const cell = element.matches(cells);
      if (!cell && !element.matches(controls) && !element.matches(labels)) {
        if (styleOf(element).cursor !== 'pointer') continue;
        const parent = element.parentElement;
        if (parent && styleOf(parent).cursor === 'pointer' && (element.childElementCount || parent.matches(controls))) continue;
      }
      const rect = elementRect(element);
      if (!rect) continue;
      const image = cell ? element.querySelector('img[alt], img[title]') : null;
      const text = renderedText(element) || normalize(image?.getAttribute('alt') ?? image?.getAttribute('title'));
      const title = titleOf(element);
      const ariaLabel = normalize(element.getAttribute('aria-label'));
      const placeholder = normalize(element.getAttribute('placeholder'));
      const secret = element instanceof HTMLInputElement && element.type === 'password';
      const value = secret ? '' : element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement ||
        element instanceof HTMLSelectElement ? element.value : '';
      if (cell && !text && !title && !ariaLabel) continue;
      if (![text, title, ariaLabel, placeholder, value].some(includesFilter)) continue;
      elements.push({
        tag: element.localName, role: (element.getAttribute('role') ?? '').slice(0, 120), text: text.slice(0, 120),
        title: title.slice(0, 240), ariaLabel: ariaLabel.slice(0, 240), placeholder: placeholder.slice(0, 240),
        value: value.slice(0, 240), disabled: isDisabled(element),
        draggable: element instanceof HTMLElement && element.draggable, rect: inputRect(rect),
      });
    }
  }

  return { kind: 'snapshot' as const, snapshot: { url: location.origin + location.pathname, title: document.title, zoomFactor, viewport, text, elements } };
}

async function queryPage(contents: WebContents, query: PageQuery): Promise<ReturnType<typeof inspectDocument>> {
  await waitForDocument(contents);
  return withTimeout(contents.executeJavaScript(
    `(${inspectDocument.toString()})(${JSON.stringify(query)}, ${JSON.stringify(contents.getZoomFactor())})`,
  ), 2500, 'Tempo limite da consulta ao DOM excedido');
}

async function snapshotDom(contents: WebContents, body: Record<string, unknown>) {
  const { filter, selector } = body;
  if (filter !== undefined && typeof filter !== 'string') throw new RequestError(400, 'Filtro inválido');
  if (selector !== undefined && typeof selector !== 'string') throw new RequestError(400, 'Seletor CSS inválido');
  const limit = body.limit === undefined ? 120 : integerField(body.limit, 'limit', 1, 300);
  const result = await queryPage(contents, { kind: 'snapshot', filter, selector, limit });
  if (result.kind !== 'snapshot') throw new RequestError(400, 'Seletor CSS inválido');
  return result.snapshot;
}

async function clickText(panels: PanelManager, contents: WebContents, body: Record<string, unknown>) {
  const text = stringField(body.text, 'text').trim();
  if (!text) throw new RequestError(400, 'Texto de busca vazio');
  const exact = body.exact === undefined ? false : body.exact;
  if (typeof exact !== 'boolean') throw new RequestError(400, 'exact deve ser booleano');
  const index = body.index === undefined ? 0 : integerField(body.index, 'index', 0, Number.MAX_SAFE_INTEGER);
  const options = clickOptions(body);
  const result = await queryPage(contents, { kind: 'match', text, exact, index });
  if (result.kind !== 'match') {
    const count = result.kind === 'missing-match' ? result.matchesCount : 0;
    throw new RequestError(404, `Elemento visível correspondente não encontrado (index ${index}, ${count} correspondências)`);
  }
  const { matched } = result;
  await sendInput(panels, contents, { action: 'click', x: matched.x, y: matched.y, ...options });
  return { ok: true, matched };
}

async function sendInput(panels: PanelManager, contents: WebContents, body: Record<string, unknown>): Promise<void> {
  const send = (event: Parameters<WebContents['sendInputEvent']>[0]) => {
    if (contents.isDestroyed() || contents.isCrashed()) {
      throw new RequestError(409, 'Painel indisponível');
    }
    panels.sendControlInput(contents, event);
  };
  const point = (x: string, y: string) => ({ x: numberField(body[x], x), y: numberField(body[y], y) });

  switch (body.action) {
    case 'move':
      send({ type: 'mouseMove', ...point('x', 'y') });
      return;
    case 'click': {
      const position = point('x', 'y');
      const { button, clickCount: count, modifiers } = clickOptions(body);
      send({ type: 'mouseMove', ...position, modifiers });
      for (let clickCount = 1; clickCount <= count; clickCount++) {
        await delay(35);
        send({ type: 'mouseDown', ...position, button, clickCount, modifiers });
        await delay(45);
        send({ type: 'mouseUp', ...position, button, clickCount, modifiers });
      }
      return;
    }
    case 'drag': {
      const from = point('fromX', 'fromY');
      const to = point('toX', 'toY');
      const steps = body.steps === undefined ? 8 : body.steps;
      if (typeof steps !== 'number' || !Number.isInteger(steps) || steps < 1 || steps > 120) {
        throw new RequestError(400, 'steps deve ser um inteiro entre 1 e 120');
      }
      const button: MouseInputEvent['button'] = 'left';
      await withDebugger(contents, async (debuggerClient) => {
        let dragData: Record<string, unknown> | undefined;
        const onMessage = (_event: Electron.Event, method: string, params: { data: Record<string, unknown> }) => {
          if (method === 'Input.dragIntercepted') dragData = params.data;
        };
        const zoom = contents.getZoomFactor();
        const dispatchDrag = (type: string, { x, y }: { x: number; y: number }) =>
          debuggerClient.sendCommand('Input.dispatchDragEvent', { type, x: x / zoom, y: y / zoom, data: dragData });

        // Keep native pointer events and complete Chromium's HTML5 drag without an OS mouse.
        await debuggerClient.sendCommand('Input.setInterceptDrags', { enabled: true });
        debuggerClient.on('message', onMessage);
        let pressed = false;
        try {
          send({ type: 'mouseMove', ...from });
          send({ type: 'mouseDown', ...from, button, clickCount: 1, modifiers: ['leftbuttondown'] });
          pressed = true;
          let entered = false;
          for (let step = 1; step <= steps; step++) {
            const position = {
              x: Math.round(from.x + (to.x - from.x) * step / steps),
              y: Math.round(from.y + (to.y - from.y) * step / steps),
            };
            send({ type: 'mouseMove', ...position, button, modifiers: ['leftbuttondown'] });
            await delay(16);
            if (dragData) {
              if (!entered) await dispatchDrag('dragEnter', position);
              entered = true;
              await dispatchDrag('dragOver', position);
            }
          }
          if (dragData) {
            await dispatchDrag('drop', to);
            dragData = undefined;
          }
        } finally {
          debuggerClient.off('message', onMessage);
          try {
            if (dragData && debuggerClient.isAttached()) await dispatchDrag('dragCancel', to);
          } finally {
            try {
              if (pressed && !contents.isDestroyed() && !contents.isCrashed()) {
                send({ type: 'mouseUp', ...to, button, clickCount: 1 });
              }
            } finally {
              if (!contents.isDestroyed() && debuggerClient.isAttached()) {
                await debuggerClient.sendCommand('Input.setInterceptDrags', { enabled: false });
              }
            }
          }
        }
      });
      return;
    }
    case 'wheel': {
      const { x, y } = point('x', 'y');
      const deltaX = body.deltaX === undefined ? 0 : numberField(body.deltaX, 'deltaX');
      const deltaY = body.deltaY === undefined ? 0 : numberField(body.deltaY, 'deltaY');
      const zoom = contents.getZoomFactor();
      await withDebugger(contents, (debuggerClient) => withTimeout(
        debuggerClient.sendCommand('Input.dispatchMouseEvent', {
          type: 'mouseWheel', x: x / zoom, y: y / zoom, deltaX: -deltaX / zoom, deltaY: -deltaY / zoom,
        }), 2500, 'Tempo limite de rolagem excedido',
      ));
      return;
    }
    case 'type': {
      if (typeof body.text !== 'string') throw new RequestError(400, 'Texto inválido');
      for (const character of body.text) {
        const keyCode = character === '\n' ? 'Return' : character === '\t' ? 'Tab' : character;
        send({ type: 'keyDown', keyCode });
        send({ type: 'char', keyCode });
        send({ type: 'keyUp', keyCode });
        await delay(35);
      }
      return;
    }
    case 'key': {
      const keyCode = stringField(body.keyCode, 'keyCode');
      const event = { keyCode, modifiers: inputModifiers(body.modifiers) };
      send({ type: 'keyDown', ...event });
      send({ type: 'keyUp', ...event });
      return;
    }
    default:
      throw new RequestError(400, 'Ação inválida');
  }
}

function json(response: ServerResponse, status: number, value: unknown): void {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(value));
}

async function runBatch(
  panels: PanelManager, contents: WebContents, gameId: string, profileId: string, steps: unknown[],
): Promise<unknown[]> {
  const results: unknown[] = [];
  let inputPending = false;
  const flushInput = async () => {
    if (!inputPending) return;
    inputPending = false;
    await waitForRender(contents);
  };
  for (const [stepIndex, step] of steps.entries()) {
    try {
      if (!step || typeof step !== 'object' || Array.isArray(step)) {
        throw new RequestError(400, 'Envie um objeto para cada step');
      }
      const body = step as Record<string, unknown>;
      const action = body.action ?? body.type;
      switch (action) {
        case 'zoom': {
          const zoomFactor = zoomField(body.zoomFactor);
          await flushInput();
          panels.setPanelZoom(gameId, profileId, zoomFactor);
          await waitForRender(contents);
          results.push({ ok: true, zoomFactor });
          break;
        }
        case 'wait':
          await delay(integerField(body.ms, 'ms', 0, 10_000));
          results.push({ ok: true });
          break;
        case 'dom':
          await flushInput();
          results.push(await snapshotDom(contents, body));
          break;
        case 'click-text':
          await flushInput();
          results.push(await clickText(panels, contents, body));
          inputPending = true;
          break;
        case 'click':
        case 'move':
        case 'drag':
        case 'wheel':
        case 'type':
        case 'key':
          await sendInput(panels, contents, { ...body, action });
          results.push({ ok: true });
          inputPending = true;
          break;
        default:
          throw new RequestError(400, 'Ação inválida');
      }
      if (stepIndex === steps.length - 1) await flushInput();
    } catch (error) {
      await flushInput().catch(() => undefined);
      if (error instanceof RequestError) {
        throw new BatchStepError(error.status, error.message, stepIndex, results.slice(0, stepIndex));
      }
      console.error('Falha em step da ponte de controle', error);
      throw new BatchStepError(503, 'Falha na operação do painel', stepIndex, results.slice(0, stepIndex));
    }
  }
  return results;
}

export function startControlBridge(
  panels: PanelManager,
  userData: string,
  readTelemetry: () => unknown,
  mode: Exclude<ControlBridgeMode, 'off'>,
): () => void {
  const token = randomBytes(32).toString('hex');
  const authorization = Buffer.from(`Bearer ${token}`);
  const descriptor = join(userData, 'control-bridge.json');
  const pendingOperations = new WeakMap<WebContents, Promise<unknown>>();
  let stopped = false;
  let published = false;

  const viewFor = (gameId: unknown, profileId: unknown) => {
    const view = panels.getControlView(stringField(gameId, 'gameId'), stringField(profileId, 'profileId'), mode === 'full');
    if (!view) throw new RequestError(404, 'Painel inexistente');
    return view;
  };

  function enqueue<T>(contents: WebContents, operation: () => Promise<T>): Promise<T> {
    const previous = pendingOperations.get(contents) ?? Promise.resolve();
    const current = previous.then(() => {
      if (stopped || contents.isDestroyed() || contents.isCrashed()) {
        throw new RequestError(409, 'Painel indisponível');
      }
      return operation();
    });
    pendingOperations.set(contents, current.catch(() => undefined));
    return current;
  }

  function control<T>(view: WebContentsView, operation: (contents: WebContents) => Promise<T>, restorePlacement = false) {
    const contents = view.webContents;
    return enqueue(contents, async () => {
      const endControl = panels.beginControl(view, restorePlacement);
      try {
        await waitForDocument(contents);
        return await operation(contents);
      } finally {
        endControl();
      }
    });
  }

  async function capture(view: WebContentsView) {
    const contents = view.webContents;
    const endControl = panels.beginControl(view);
    try {
      await waitForDocument(contents);
      return await capturePage(view, contents);
    } catch (error) {
      if (error instanceof RequestError) throw error;
      console.error('Falha ao capturar painel', error);
      throw new RequestError(503, 'Painel sem imagem disponível');
    } finally {
      endControl();
    }
  }

  async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    response.setHeader('Cache-Control', 'no-store');
    const supplied = Buffer.from(request.headers.authorization ?? '');
    if (supplied.length !== authorization.length || !timingSafeEqual(supplied, authorization)) {
      response.setHeader('WWW-Authenticate', 'Bearer');
      throw new RequestError(401, 'Token inválido');
    }

    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    if (mode === 'read' && !READ_ROUTES.has(`${request.method} ${url.pathname}`)) {
      request.resume();
      throw new RequestError(403, 'A ponte está em modo só leitura');
    }
    if (request.method === 'GET' && url.pathname === '/status') {
      json(response, 200, panels.controlStatus);
      return;
    }
    if (request.method === 'GET' && url.pathname === '/telemetry') {
      json(response, 200, readTelemetry());
      return;
    }
    if (request.method === 'POST' && url.pathname === '/ensure-game') {
      const gameId = stringField((await readBody(request)).gameId, 'gameId');
      if (!panels.ensureGame(gameId)) throw new RequestError(404, 'Jogo inexistente');
      json(response, 200, { gameId });
      return;
    }
    if (request.method === 'GET' && url.pathname === '/screenshot') {
      const view = viewFor(url.searchParams.get('gameId'), url.searchParams.get('profileId'));
      const contents = view.webContents;
      const { png, width, height } = await enqueue(contents, () => capture(view));
      response.writeHead(200, {
        'Content-Type': 'image/png',
        'X-Panel-Width': width,
        'X-Panel-Height': height,
      });
      response.end(png);
      return;
    }
    if (request.method === 'GET' && url.pathname === '/save') {
      const gameId = url.searchParams.get('gameId');
      const contents = viewFor(gameId, url.searchParams.get('profileId')).webContents;
      const rule = gameSaveRule(stringField(gameId, 'gameId'), contents.getURL());
      if (!rule) throw new RequestError(404, 'Este jogo não tem leitura de save ou não está na página do jogo');
      // An isolated world reads the storage without touching the game's own code or the panel.
      const save: unknown = await withTimeout(contents.executeJavaScriptInIsolatedWorld(1001, [{
        code: `(${readSaveFromStorage.toString()})(localStorage, ${JSON.stringify(rule.keyPattern)})`,
      }]), 2500, 'Tempo limite da leitura do save excedido');
      if (typeof save !== 'string') throw new RequestError(404, 'Save não encontrado: entre na conta do jogo no hub');
      json(response, 200, { save });
      return;
    }
    if (request.method === 'POST' && url.pathname === '/reload') {
      const body = await readBody(request);
      const gameId = stringField(body.gameId, 'gameId');
      const profileId = stringField(body.profileId, 'profileId');
      const contents = viewFor(gameId, profileId).webContents;
      await enqueue(contents, async () => {
        panels.reloadPanel(gameId, profileId);
        await waitForDocument(contents);
      });
      json(response, 200, { ok: true });
      return;
    }
    if (request.method === 'POST' && url.pathname === '/zoom') {
      const body = await readBody(request);
      const gameId = stringField(body.gameId, 'gameId');
      const profileId = stringField(body.profileId, 'profileId');
      const zoomFactor = zoomField(body.zoomFactor);
      const view = viewFor(gameId, profileId);
      await control(view, async (contents) => {
        panels.setPanelZoom(gameId, profileId, zoomFactor);
        await waitForRender(contents);
      });
      json(response, 200, { ok: true, zoomFactor });
      return;
    }
    if (request.method === 'POST' && url.pathname === '/input') {
      const body = await readBody(request);
      const view = viewFor(body.gameId, body.profileId);
      await control(view, async (contents) => {
        await waitForRender(contents);
        await sendInput(panels, contents, body);
        await waitForRender(contents);
      });
      json(response, 200, { ok: true });
      return;
    }
    if (request.method === 'POST' && url.pathname === '/dom') {
      const body = await readBody(request);
      const view = viewFor(body.gameId, body.profileId);
      json(response, 200, await control(view, (contents) => snapshotDom(contents, body)));
      return;
    }
    if (request.method === 'POST' && url.pathname === '/click-text') {
      const body = await readBody(request);
      const view = viewFor(body.gameId, body.profileId);
      const result = await control(view, async (contents) => {
        const result = await clickText(panels, contents, body);
        await waitForRender(contents);
        return result;
      });
      json(response, 200, result);
      return;
    }
    if (request.method === 'POST' && url.pathname === '/batch') {
      const body = await readBody(request, 65_536);
      const gameId = stringField(body.gameId, 'gameId');
      const profileId = stringField(body.profileId, 'profileId');
      const { steps } = body;
      if (!Array.isArray(steps) || steps.length > 50) throw new RequestError(400, 'steps deve ser um array de até 50 ações');
      const view = viewFor(gameId, profileId);
      const results = await control(view, (contents) => runBatch(panels, contents, gameId, profileId, steps), true);
      json(response, 200, { ok: true, results });
      return;
    }
    throw new RequestError(404, 'Endpoint inexistente');
  }

  const server = createServer((request, response) => {
    void handle(request, response).catch((error: unknown) => {
      if (error instanceof BatchStepError) {
        json(response, error.status, { error: error.message, stepIndex: error.stepIndex, results: error.results });
        return;
      }
      if (error instanceof RequestError) {
        json(response, error.status, { error: error.message });
        return;
      }
      console.error('Falha na ponte de controle', error);
      json(response, 500, { error: 'Falha na operação do painel' });
    });
  });

  function stop(): void {
    if (stopped) return;
    stopped = true;
    server.close();
    server.closeAllConnections();
    if (published) {
      try {
        const owner = JSON.parse(readFileSync(descriptor, 'utf8'));
        if (owner?.pid === process.pid && owner.token === token) rmSync(descriptor, { force: true });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
          console.error('Falha ao remover o descritor da ponte de controle', error);
        }
      }
    }
  }

  server.on('error', (error) => {
    console.error('Falha no servidor da ponte de controle', error);
    stop();
  });
  server.listen(0, '127.0.0.1', () => {
    const address = server.address();
    if (stopped || !address || typeof address === 'string') return;
    const temporary = `${descriptor}.${process.pid}.${randomBytes(8).toString('hex')}.tmp`;
    try {
      writeFileSync(temporary, JSON.stringify({
        pid: process.pid,
        mode,
        port: address.port,
        token,
        startedAt: new Date().toISOString(),
      }), { mode: 0o600, flag: 'wx' });
      renameSync(temporary, descriptor);
      published = true;
    } catch (error) {
      console.error('Falha ao publicar o descritor da ponte de controle', error);
      stop();
    } finally {
      rmSync(temporary, { force: true });
    }
  });

  return stop;
}
