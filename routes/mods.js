var express = require('express')
var multer = require('multer')

var ModUploads = require('../lib/mod_upload')
var isWorkshopId = require('../lib/workshop_id')

// Folder uploads send each file with its path relative to the picked folder's parent
var upload = multer({ storage: multer.diskStorage({}), preservePath: true, limits: { files: 50000 } })

function invalidId (res, id) {
  res.status(400).send('Invalid Steam Workshop ID: ' + id)
}

function workshopDisabled (res) {
  res.status(404).send('Steam Workshop is disabled')
}

module.exports = function (modsManager) {
  var router = express.Router()
  var uploads = new ModUploads(modsManager)

  function uploadResult (res, status) {
    return function (err, result) {
      if (err) {
        return res.status(err.invalid ? 400 : err.notFound ? 404 : 500).send(err.message || String(err))
      }
      res.status(status || (result.conflicts.length ? 409 : 201)).json(result)
    }
  }

  // A zip file or the files of a mod folder, mods with existing folders wait for confirmation
  router.post('/upload', upload.array('files'), function (req, res) {
    uploads.upload(req.body.folder, req.files || [], uploadResult(res))
  })

  router.post('/upload/:id', function (req, res) {
    uploads.confirm(req.params.id, uploadResult(res, 201))
  })

  router.delete('/upload/:id', function (req, res) {
    uploads.cancel(req.params.id, function (err) {
      if (err) {
        return res.status(err.notFound ? 404 : 500).send(err.message || String(err))
      }
      res.status(204).send()
    })
  })

  router.get('/', function (req, res) {
    res.send(modsManager.mods)
  })

  router.post('/', function (req, res) {
    if (!modsManager.download) {
      return workshopDisabled(res)
    }

    if (!isWorkshopId(req.body.id)) {
      return invalidId(res, req.body.id)
    }

    modsManager.download(req.body.id)
    res.status(204).send()
  })

  router.put('/:mod', function (req, res) {
    if (!modsManager.download) {
      return workshopDisabled(res)
    }

    if (!isWorkshopId(req.params.mod)) {
      return invalidId(res, req.params.mod)
    }

    modsManager.download(req.params.mod)
    res.status(204).send()
  })

  router.delete('/:mod', function (req, res) {
    modsManager.delete(req.params.mod, function (err) {
      if (err) {
        res.status(err.invalid ? 400 : 500).send(err.message || String(err))
      } else {
        res.status(204).send()
      }
    })
  })

  router.post('/refresh', function (req, res) {
    modsManager.updateMods()
    res.status(204).send()
  })

  router.post('/search', function (req, res) {
    if (!modsManager.search) {
      return workshopDisabled(res)
    }

    var query = req.body.query || ''
    modsManager.search(query, function (err, mods) {
      if (err || !mods) {
        res.status(500).send(err ? err.message || String(err) : 'No search results')
      } else {
        res.send(mods)
      }
    })
  })

  return router
}
