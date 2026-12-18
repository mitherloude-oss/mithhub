// First code in each isolated worker. Gives the simulator's files the few Node pieces they use, over
// what the app handed in: there is no disk, network or Node here.
self.onmessage = (first) => {
  const setup = first.data;
  const { Worker: RealWorker, Blob: RealBlob, URL: RealURL } = self;
  const send = self.postMessage.bind(self);
  const files = setup.files;
  const waiting = [];
  let onMessage = (data) => waiting.push(data);
  self.onmessage = (event) => onMessage(event.data);

  class Worker {
    constructor(file, { workerData }) {
      this.handlers = {};
      this.real = new RealWorker(RealURL.createObjectURL(new RealBlob([setup.sources['boot.js']])));
      this.real.onmessage = (event) => this.handlers.message?.(event.data);
      this.real.onerror = (event) => this.handlers.error?.(new Error(event.message));
      this.real.postMessage({ ...setup, entry: file.split('/').pop(), workerData, files });
    }
    on(name, handler) {
      this.handlers[name] = handler;
    }
    postMessage(data) {
      this.real.postMessage(data);
    }
  }
  const process = {
    pid: 1,
    argv: ['node', setup.entry, ...(setup.args ?? [])],
    on() {},
    exit: (code) => send({ exit: code, output: files.output ?? '' }),
  };
  const console = { log() {}, error: (...parts) => send({ problem: parts.map((part) => String(part?.stack ?? part)).join(' ').slice(0, 500) }) };
  const builtin = {
    fs: {
      readFileSync: (name) => {
        if (!(name in files)) throw new Error(`no file ${name}`);
        return files[name];
      },
      writeFileSync: (name, text) => void (files[name] = text),
      rmSync: (name) => void delete files[name],
    },
    path: { resolve: (name) => name, join: (...parts) => parts.join('/') },
    os: { tmpdir: () => 'tmp', cpus: () => ({ length: setup.cores }) },
    worker_threads: {
      Worker,
      workerData: setup.workerData,
      parentPort: {
        on: (_name, handler) => {
          onMessage = handler;
          waiting.splice(0).forEach(handler);
        },
        postMessage: send,
      },
    },
    jogo: setup.game,
  };
  const loaded = {};
  const require = (name) => {
    if (builtin[name]) return builtin[name];
    const file = `${name.replace('./', '').replace(/\.js$/, '')}.js`;
    if (!loaded[file]) {
      loaded[file] = { exports: {} };
      new Function('require', 'module', 'process', 'console', '__dirname', setup.sources[file])(require, loaded[file], process, console, '.');
    }
    return loaded[file].exports;
  };
  require(`./${setup.entry}`);
};
