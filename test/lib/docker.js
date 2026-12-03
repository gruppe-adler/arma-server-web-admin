var fs = require('fs')
var http = require('http')
var os = require('os')
var path = require('path')
var stream = require('stream')
require('should')

var Docker = require('../../lib/docker')

function frame (type, text) {
  var payload = Buffer.from(text)
  var header = Buffer.alloc(8)
  header[0] = type
  header.writeUInt32BE(payload.length, 4)
  return Buffer.concat([header, payload])
}

function collect (readable) {
  return new Promise(function (resolve) {
    var chunks = []
    readable.on('data', function (chunk) {
      chunks.push(chunk)
    })
    readable.on('end', function () {
      resolve(Buffer.concat(chunks).toString())
    })
  })
}

describe('Docker', function () {
  describe('demux()', function () {
    it('should split stdout and stderr frames across chunks', function () {
      var source = new stream.PassThrough()
      var output = Docker.demux(source)
      var data = Buffer.concat([frame(1, 'Loading\n'), frame(2, 'error\n'), frame(1, 'done\n')])

      var result = Promise.all([collect(output.stdout), collect(output.stderr)])
      source.write(data.subarray(0, 5))
      source.write(data.subarray(5, 20))
      source.end(data.subarray(20))

      return result.then(function (texts) {
        texts.should.eql(['Loading\ndone\n', 'error\n'])
      })
    })
  })

  describe('requests', function () {
    var socketPath
    var server
    var requests
    var handler

    beforeEach(function (done) {
      // Docker Desktop on Windows listens on a named pipe as well
      socketPath = process.platform === 'win32'
        ? '\\\\.\\pipe\\docker-test-' + process.pid + '-' + Date.now()
        : path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'docker-test-')), 'docker.sock')
      requests = []
      server = http.createServer(function (req, res) {
        var chunks = []
        req.on('data', function (chunk) {
          chunks.push(chunk)
        })
        req.on('end', function () {
          var body = Buffer.concat(chunks).toString()
          requests.push({ method: req.method, url: req.url, body: body ? JSON.parse(body) : null })
          handler(req, res)
        })
      })
      server.listen(socketPath, done)
    })

    afterEach(function (done) {
      server.closeAllConnections()
      server.close(function () {
        if (process.platform !== 'win32') {
          fs.rmSync(path.dirname(socketPath), { recursive: true, force: true })
        }
        done()
      })
    })

    it('should create containers with name and spec', function () {
      handler = function (req, res) {
        res.writeHead(201, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ Id: 'abc' }))
      }

      return new Docker({ socket: socketPath }).createContainer('arma-server-test', { Image: 'image' }).then(function (result) {
        result.should.eql({ Id: 'abc' })
        requests.should.eql([{ method: 'POST', url: '/containers/create?name=arma-server-test', body: { Image: 'image' } }])
      })
    })

    it('should reject with message and status code of Docker', function () {
      handler = function (req, res) {
        res.writeHead(404, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ message: 'No such image: image:latest' }))
      }

      return new Docker({ socket: socketPath }).createContainer('test', { Image: 'image' }).then(function () {
        throw new Error('should fail')
      }, function (err) {
        err.statusCode.should.equal(404)
        err.message.should.equal('Docker POST /containers/create failed (404): No such image: image:latest')
      })
    })

    it('should list containers by label', function () {
      handler = function (req, res) {
        res.end('[]')
      }

      return new Docker({ socket: socketPath }).listContainers('instance=arma-server').then(function () {
        var url = new URL(requests[0].url, 'http://docker')
        url.pathname.should.equal('/containers/json')
        url.searchParams.get('all').should.equal('true')
        JSON.parse(url.searchParams.get('filters')).should.eql({ label: ['instance=arma-server'] })
      })
    })

    it('should resolve wait once Docker waits and the exit code once the container exits', function () {
      var respond
      handler = function (req, res) {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.flushHeaders()
        respond = function () {
          res.end(JSON.stringify({ StatusCode: 139 }))
        }
      }

      return new Docker({ socket: socketPath }).waitContainer('test', 'next-exit').then(function (wait) {
        requests[0].url.should.equal('/containers/test/wait?condition=next-exit')
        respond()
        return wait.exit
      }).then(function (code) {
        code.should.equal(139)
      })
    })

    it('should follow demultiplexed output', function () {
      handler = function (req, res) {
        res.writeHead(200, { 'Content-Type': 'application/vnd.docker.multiplexed-stream' })
        res.end(Buffer.concat([frame(1, 'out\n'), frame(2, 'err\n')]))
      }

      return new Docker({ socket: socketPath }).containerLogs('test', { tail: 0 }).then(function (output) {
        var url = new URL(requests[0].url, 'http://docker')
        url.searchParams.get('follow').should.equal('true')
        url.searchParams.get('tail').should.equal('0')
        return Promise.all([collect(output.stdout), collect(output.stderr)])
      }).then(function (texts) {
        texts.should.eql(['out\n', 'err\n'])
      })
    })

    it('should pull images by tag and report errors', function () {
      handler = function (req, res) {
        res.end('{"status":"Pulling"}\n{"error":"denied"}\n')
      }

      return new Docker({ socket: socketPath }).pullImage('ghcr.io/org/image:latest').then(function () {
        throw new Error('should fail')
      }, function (err) {
        requests[0].url.should.equal('/images/create?fromImage=ghcr.io%2Forg%2Fimage&tag=latest')
        err.message.should.equal('Docker pull of ghcr.io/org/image:latest failed: denied')
      })
    })
  })
})
