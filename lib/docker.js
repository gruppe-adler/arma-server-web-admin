var http = require('http')
var stream = require('stream')

// Minimal Docker Engine API client over the Docker socket or a socket proxy, for the containers
// of the Docker launcher
var Docker = function (options) {
  options = options || {}
  this.socketPath = options.socket || (options.host ? null : '/var/run/docker.sock')
  this.host = options.host || null
  this.port = options.port || 2375
}

function dockerError (method, path, statusCode, body) {
  var message = body
  try {
    message = JSON.parse(body).message || body
  } catch (e) {}

  var err = new Error('Docker ' + method + ' ' + path.split('?')[0] + ' failed (' + statusCode + '): ' + String(message).trim())
  err.statusCode = statusCode
  return err
}

// Resolves with the response once its headers arrived, the body is still to be read
Docker.prototype.open = function (method, path, body) {
  var self = this
  var payload = body === undefined ? null : Buffer.from(JSON.stringify(body))

  return new Promise(function (resolve, reject) {
    var options = {
      method: method,
      path: path,
      headers: { Host: 'docker' }
    }

    if (self.socketPath) {
      options.socketPath = self.socketPath
    } else {
      options.host = self.host
      options.port = self.port
    }

    if (payload) {
      options.headers['Content-Type'] = 'application/json'
      options.headers['Content-Length'] = payload.length
    }

    var req = http.request(options, function (res) {
      if (res.statusCode >= 400) {
        readBody(res).then(function (text) {
          reject(dockerError(method, path, res.statusCode, text))
        }, reject)
        return
      }

      resolve(res)
    })
    req.on('error', reject)
    req.end(payload)
  })
}

function readBody (res) {
  return new Promise(function (resolve, reject) {
    var chunks = []
    res.on('data', function (chunk) {
      chunks.push(chunk)
    })
    res.on('end', function () {
      resolve(Buffer.concat(chunks).toString())
    })
    res.on('error', reject)
  })
}

// Resolves with the parsed JSON body, or null for an empty body
Docker.prototype.request = function (method, path, body) {
  return this.open(method, path, body)
    .then(readBody)
    .then(function (text) {
      return text ? JSON.parse(text) : null
    })
}

function query (params) {
  var parts = Object.keys(params).filter(function (key) {
    return params[key] !== undefined && params[key] !== null
  }).map(function (key) {
    return encodeURIComponent(key) + '=' + encodeURIComponent(params[key])
  })

  return parts.length ? '?' + parts.join('&') : ''
}

function containerPath (id, action, params) {
  return '/containers/' + encodeURIComponent(id) + (action ? '/' + action : '') + query(params || {})
}

Docker.prototype.createContainer = function (name, spec) {
  return this.request('POST', '/containers/create' + query({ name: name }), spec)
}

Docker.prototype.startContainer = function (id) {
  return this.request('POST', containerPath(id, 'start'))
}

Docker.prototype.stopContainer = function (id, timeout) {
  return this.request('POST', containerPath(id, 'stop', { t: timeout }))
}

Docker.prototype.removeContainer = function (id) {
  return this.request('DELETE', containerPath(id, null, { force: 'true' }))
}

Docker.prototype.inspectContainer = function (id) {
  return this.request('GET', containerPath(id, 'json'))
}

Docker.prototype.listContainers = function (label) {
  return this.request('GET', '/containers/json' + query({ all: 'true', filters: JSON.stringify({ label: [label] }) }))
}

Docker.prototype.containerStats = function (id) {
  return this.request('GET', containerPath(id, 'stats', { stream: 'false' }))
}

// Resolves once Docker is waiting for the container, with { exit } a promise of the exit code
Docker.prototype.waitContainer = function (id, condition) {
  return this.open('POST', containerPath(id, 'wait', { condition: condition }))
    .then(function (res) {
      var exit = readBody(res).then(function (text) {
        var result = JSON.parse(text)
        if (result.Error && result.Error.Message) {
          throw new Error(result.Error.Message)
        }
        return result.StatusCode
      })

      return { exit: exit }
    })
}

// Output of a container without TTY, stdout and stderr multiplexed into frames
Docker.prototype.containerLogs = function (id, params) {
  return this.open('GET', containerPath(id, 'logs', Object.assign({ follow: 'true', stdout: 'true', stderr: 'true' }, params)))
    .then(function (res) {
      return demux(res)
    })
}

// Pulls an image, the progress is only read for errors
Docker.prototype.pullImage = function (image) {
  var params = { fromImage: image }
  var tagMatch = image.match(/^(.*):([^:/]+)$/)
  if (tagMatch && image.indexOf('@') < 0) {
    params = { fromImage: tagMatch[1], tag: tagMatch[2] }
  }

  return this.open('POST', '/images/create' + query(params))
    .then(readBody)
    .then(function (text) {
      text.split('\n').forEach(function (line) {
        if (!line.trim()) {
          return
        }

        var progress = JSON.parse(line)
        if (progress.error) {
          throw new Error('Docker pull of ' + image + ' failed: ' + progress.error)
        }
      })
    })
}

// Splits multiplexed frames (stream type, 3 bytes padding, 4 bytes size, payload) into stdout and stderr
function demux (source) {
  var stdout = new stream.PassThrough()
  var stderr = new stream.PassThrough()
  var buffer = Buffer.alloc(0)

  source.on('data', function (chunk) {
    buffer = Buffer.concat([buffer, chunk])

    while (buffer.length >= 8) {
      var size = buffer.readUInt32BE(4)
      if (buffer.length < 8 + size) {
        break
      }

      var payload = buffer.subarray(8, 8 + size)
      if (buffer[0] === 2) {
        stderr.write(payload)
      } else {
        stdout.write(payload)
      }

      buffer = buffer.subarray(8 + size)
    }
  })

  // A dropped connection ends the output as well, the caller checks whether the container still runs
  var ended = false
  function end () {
    if (!ended) {
      ended = true
      stdout.end()
      stderr.end()
    }
  }

  source.on('end', end)
  source.on('close', end)
  source.on('error', end)

  return { stdout: stdout, stderr: stderr }
}

Docker.demux = demux

module.exports = Docker
