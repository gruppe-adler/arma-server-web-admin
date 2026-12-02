const express = require('express')
const request = require('supertest')
require('should')

const a3syncRoute = require('../../routes/a3sync.js')

describe('a3sync route', function () {
  const servers = [{ id: 'main', title: 'Main', mods: [] }]
  const mods = { find: function () {} }
  const repository = { name: 'Adler', building: false }
  const builds = []
  const a3sync = {
    find: function (name) {
      return name === repository.name ? repository : undefined
    },
    status: function () {
      return [{ name: 'Adler', building: repository.building }]
    },
    build: function (name, buildServers, buildMods) {
      builds.push([name, buildServers, buildMods])
      return Promise.reject(new Error('reported with a notification'))
    }
  }
  const manager = {
    getServers: function () {
      return servers
    }
  }

  const app = express()
  app.use('/api/a3sync', a3syncRoute(a3sync, manager, mods))

  beforeEach(function () {
    builds.length = 0
    repository.building = false
  })

  it('should list repository status', function (done) {
    request(app)
      .get('/api/a3sync')
      .expect(200, [{ name: 'Adler', building: false }])
      .end(done)
  })

  it('should build repository with servers and mods in the background', function (done) {
    request(app)
      .post('/api/a3sync/Adler/build')
      .expect(202)
      .end(function (err) {
        builds.should.eql([['Adler', servers, mods]])
        done(err)
      })
  })

  it('should not build twice at once', function (done) {
    repository.building = true
    request(app)
      .post('/api/a3sync/Adler/build')
      .expect(409, 'ArmA3Sync repository Adler is already building')
      .end(function (err) {
        builds.should.eql([])
        done(err)
      })
  })

  it('should not build unknown repositories', function (done) {
    request(app)
      .post('/api/a3sync/Other/build')
      .expect(404, 'Unknown ArmA3Sync repository: Other')
      .end(done)
  })
})
