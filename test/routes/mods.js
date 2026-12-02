const express = require('express')
const request = require('supertest')
require('should')

const Mods = require('../../lib/mods.js')
const modsRoute = require('../../routes/mods.js')

describe('mods route with local mods', function () {
  const app = express()
  app.use(express.json())
  app.use('/api/mods', modsRoute(new Mods({ path: '/nonexistent' })))

  it('should not download from Steam Workshop', function (done) {
    request(app)
      .post('/api/mods')
      .send({ id: '450814997' })
      .expect(404, 'Steam Workshop is disabled')
      .end(done)
  })

  it('should not search Steam Workshop', function (done) {
    request(app)
      .post('/api/mods/search')
      .send({ query: 'cba' })
      .expect(404, 'Steam Workshop is disabled')
      .end(done)
  })

  it('should not delete unknown mods', function (done) {
    request(app)
      .delete('/api/mods/..%2F..')
      .expect(400, 'Invalid mod: ../..')
      .end(done)
  })
})

describe('mods route uploads', function () {
  const fs = require('fs')
  const os = require('os')
  const path = require('path')
  const createZip = require('../helpers/zip')

  let devPath
  let app

  beforeEach(function (done) {
    devPath = fs.mkdtempSync(path.join(os.tmpdir(), 'arma-upload-route-'))
    const mods = new Mods({ localMods: [devPath] })
    app = express()
    app.use(express.json())
    app.use('/api/mods', modsRoute(mods))
    mods.updateMods(function () {
      done()
    })
  })

  afterEach(function () {
    fs.rmSync(devPath, { recursive: true, force: true })
  })

  it('should install an uploaded zip file', function (done) {
    request(app)
      .post('/api/mods/upload')
      .field('folder', '0')
      .attach('files', createZip({ '@dev/addons/dev.pbo': 'pbo' }), 'dev.zip')
      .expect(201)
      .end(function (err, res) {
        res.body.should.have.properties({ mods: ['@dev'], conflicts: [] })
        fs.existsSync(path.join(devPath, '@dev', 'addons', 'dev.pbo')).should.be.true()
        done(err)
      })
  })

  it('should keep paths of uploaded folders and replace mods after confirmation', function (done) {
    fs.mkdirSync(path.join(devPath, '@dev', 'addons'), { recursive: true })
    request(app)
      .post('/api/mods/upload')
      .field('folder', '0')
      .attach('files', Buffer.from('pbo'), { filepath: '@dev/addons/new.pbo' }) // filename would be cut to new.pbo
      .expect(409)
      .end(function (err, res) {
        if (err) {
          return done(err)
        }
        res.body.conflicts.should.eql(['@dev'])
        request(app)
          .post('/api/mods/upload/' + res.body.id)
          .expect(201)
          .end(function (err) {
            fs.readdirSync(path.join(devPath, '@dev', 'addons')).should.eql(['new.pbo'])
            done(err)
          })
      })
  })

  it('should cancel pending uploads', function (done) {
    fs.mkdirSync(path.join(devPath, '@dev', 'addons'), { recursive: true })
    request(app)
      .post('/api/mods/upload')
      .field('folder', '0')
      .attach('files', Buffer.from('pbo'), { filepath: '@dev/addons/new.pbo' }) // filename would be cut to new.pbo
      .expect(409)
      .end(function (err, res) {
        if (err) {
          return done(err)
        }
        request(app)
          .delete('/api/mods/upload/' + res.body.id)
          .expect(204)
          .end(function (err) {
            fs.readdirSync(path.join(devPath, '@dev', 'addons')).should.eql([])
            done(err)
          })
      })
  })

  it('should reject uploads to unknown folders and unknown pending uploads', function (done) {
    request(app)
      .post('/api/mods/upload')
      .field('folder', '5')
      .attach('files', Buffer.from('pbo'), { filepath: '@dev/addons/new.pbo' }) // filename would be cut to new.pbo
      .expect(400, 'Unknown mod folder: 5')
      .end(function (err) {
        if (err) {
          return done(err)
        }
        request(app)
          .post('/api/mods/upload/unknown')
          .expect(404)
          .end(done)
      })
  })
})
