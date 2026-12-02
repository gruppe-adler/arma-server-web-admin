var fs = require('fs')
var os = require('os')
var path = require('path')
require('should')

var LocalMods = require('../../lib/local_mods.js')

describe('LocalMods', function () {
  var gamePath

  function createFolder (folder, files) {
    fs.mkdirSync(path.join(gamePath, folder, 'addons'), { recursive: true })
    Object.keys(files || {}).forEach(function (file) {
      fs.writeFileSync(path.join(gamePath, folder, file), files[file])
    })
  }

  function updateMods (config, options, cb) {
    config = Object.assign({ path: gamePath }, config)
    var mods = new LocalMods(config, Object.assign({ root: gamePath }, options))
    mods.updateMods(function (err, list) {
      ;(err === null).should.be.true()
      cb(mods, list)
    })
  }

  function ids (list) {
    return list.map(function (mod) {
      return mod.id
    })
  }

  beforeEach(function () {
    gamePath = fs.mkdtempSync(path.join(os.tmpdir(), 'arma-local-mods-test-'))
    createFolder('@ace', { 'mod.cpp': '﻿name = "ACE3";\n', 'meta.cpp': 'protocol = 1;\npublishedid = 463939057;\nname = "ace";\n' })
    createFolder('@cba_a3')
    createFolder('@ace/optionals/@ace_compat')
    createFolder('gm')
    fs.mkdirSync(path.join(gamePath, '@empty'))
  })

  afterEach(function () {
    fs.rmSync(gamePath, { recursive: true, force: true })
  })

  describe('updateMods()', function () {
    it('should list mod folders with addons, without Creator DLCs', function (done) {
      updateMods({}, {}, function (mods, list) {
        ids(list).should.eql(['@ace/optionals/@ace_compat', '@cba_a3', '@ace'])
        done()
      })
    })

    it('should read name from mod.cpp and Workshop id from meta.cpp', function (done) {
      updateMods({}, {}, function (mods) {
        mods.find('@ace').should.eql({
          addonName: '@ace',
          downloading: false,
          id: '@ace',
          launchPath: '@ace',
          local: true,
          name: 'ACE3',
          needsUpdate: false,
          path: path.join(gamePath, '@ace'),
          source: 'local',
          workshopId: '463939057'
        })
        mods.find('@cba_a3').should.have.properties({ name: '@cba_a3', workshopId: undefined })
        done()
      })
    })

    it('should use launch path relative to the game folder as id', function (done) {
      fs.mkdirSync(path.join(gamePath, 'mods'))
      fs.renameSync(path.join(gamePath, '@cba_a3'), path.join(gamePath, 'mods', '@cba_a3'))
      var root = path.join(gamePath, 'mods')
      updateMods({}, { root: root, legacyRoot: root }, function (mods, list) {
        ids(list).should.eql(['mods/@cba_a3'])
        mods.find('mods/@cba_a3').should.have.properties({
          launchPath: path.join('mods', '@cba_a3'),
          legacyId: '@cba_a3',
          path: path.join(gamePath, 'mods', '@cba_a3')
        })
        done()
      })
    })

    it('should use absolute path outside of the game folder', function (done) {
      var otherPath = fs.mkdtempSync(path.join(os.tmpdir(), 'arma-local-mods-dev-'))
      fs.mkdirSync(path.join(otherPath, '@dev', 'addons'), { recursive: true })
      updateMods({}, { root: otherPath }, function (mods, list) {
        list.should.have.length(1)
        list[0].should.have.properties({
          id: path.join(otherPath, '@dev').split(path.sep).join('/'),
          launchPath: path.join(otherPath, '@dev'),
          path: path.join(otherPath, '@dev')
        })
        fs.rmSync(otherPath, { recursive: true, force: true })
        done()
      })
    })

    it('should mark ArmA3Sync repository mods', function (done) {
      updateMods({}, { source: 'a3sync', repository: 'Adler' }, function (mods) {
        mods.find('@cba_a3').should.have.properties({ addonName: '@cba_a3', repository: 'Adler', source: 'a3sync' })
        done()
      })
    })

    it('should skip folders listed by another source', function (done) {
      updateMods({}, { ignore: [path.join(gamePath, '@ace')] }, function (mods, list) {
        ids(list).should.eql(['@cba_a3'])
        done()
      })
    })

    it('should list nothing without folder', function (done) {
      var mods = new LocalMods({}, {})
      mods.updateMods(function (err, list) {
        ;(err === null).should.be.true()
        list.should.eql([])
        done()
      })
    })
  })

  describe('delete()', function () {
    it('should delete listed mod', function (done) {
      updateMods({}, {}, function (mods) {
        mods.delete('@cba_a3', function (err) {
          ;(err === null).should.be.true()
          fs.existsSync(path.join(gamePath, '@cba_a3')).should.be.false()
          done()
        })
      })
    })

    it('should not delete unknown folders or Creator DLCs', function (done) {
      updateMods({}, {}, function (mods) {
        mods.delete('..', function (err) {
          err.invalid.should.be.true()
          mods.delete('gm', function (err) {
            err.message.should.eql('Invalid mod: gm')
            fs.existsSync(path.join(gamePath, 'gm')).should.be.true()
            done()
          })
        })
      })
    })
  })
})
