// 皮卡鱼（修改版 KuihuaFish）在独立线程里跑 UCI，许可证见 COPYING.md
var engine = null
var waiter = null
var infos = []
var multipv = 1
var chain = null

function hasSimd() {
  try {
    return WebAssembly.validate(
      new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]),
    )
  } catch (e) {
    return false
  }
}

function load(name) {
  return fetch(name).then(function (res) {
    if (!res.ok) throw new Error(name + ' ' + res.status)
    return res.arrayBuffer()
  })
}

function loadNet() {
  return load('xiangqi-net.data').then(function (buf) {
    var bytes = new Uint8Array(buf)
    if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes
    var stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
    return new Response(stream).arrayBuffer().then(function (out) {
      return new Uint8Array(out)
    })
  })
}

function onLine(line) {
  if (line.indexOf('info depth') === 0) {
    var depth = /depth (\d+)/.exec(line)
    var rank = /multipv (\d+)/.exec(line)
    var score = /score (cp|mate) (-?\d+)( lowerbound| upperbound)?/.exec(line)
    var pv = / pv (\S+)/.exec(line)
    if (depth && rank && score && pv && !score[3]) {
      var value = Number(score[2])
      infos.push({
        depth: Number(depth[1]),
        rank: Number(rank[1]),
        move: pv[1],
        mate: score[1] === 'mate' ? value : 0,
        cp: score[1] === 'cp' ? value : value > 0 ? 100000 - value : -100000 - value,
      })
    }
  }
  if (waiter && line.indexOf(waiter.prefix) === 0) {
    var done = waiter.done
    waiter = null
    done(line)
  }
}

function ask(cmd, prefix) {
  return new Promise(function (resolve) {
    waiter = { prefix: prefix, done: resolve }
    engine.postMessage(cmd)
  })
}

function boot() {
  var base = hasSimd() ? 'kuihuafish' : 'kuihuafish-nosimd'
  importScripts(base + '.js')
  return Promise.all([load(base + '.wasm'), loadNet()]).then(function (parts) {
    return KuihuaFish({ noInitialRun: true, wasmBinary: parts[0] }).then(function (mod) {
      mod.FS.writeFile('/xiangqi-c07e94a5c7cb.nnue', parts[1])
      engine = mod
      mod.addMessageListener(onLine)
      mod._main(0, 0)
      return ask('uci', 'uciok').then(function () {
        return ask('isready', 'readyok')
      })
    })
  })
}

function search(req) {
  if (req.multipv !== multipv) {
    multipv = req.multipv
    engine.postMessage('setoption name MultiPV value ' + multipv)
  }
  engine.postMessage(req.position)
  infos = []
  return ask(req.go, 'bestmove').then(function (line) {
    var best = line.split(' ')[1]
    var lines = []
    for (var i = 0; i < infos.length; i++) lines[infos[i].rank - 1] = infos[i]
    infos = []
    self.postMessage({ id: req.id, best: best, lines: lines.filter(Boolean) })
  })
}

self.onmessage = function (event) {
  var req = event.data
  if (!chain) {
    chain = boot().then(
      function () {
        self.postMessage({ type: 'ready' })
      },
      function (err) {
        self.postMessage({ type: 'failed', message: String(err && err.message ? err.message : err) })
        throw err
      },
    )
  }
  if (req.type === 'boot') return
  chain = chain.then(function () {
    return search(req)
  })
}
