var express = require('express')

module.exports = function (a3sync, manager, mods) {
  var router = express.Router()

  router.get('/', function (req, res) {
    res.send(a3sync.status())
  })

  // Builds in the background, status and notifications are sent over the socket
  router.post('/:name/build', function (req, res) {
    var repository = a3sync.find(req.params.name)

    if (!repository) {
      return res.status(404).send('Unknown ArmA3Sync repository: ' + req.params.name)
    }

    if (repository.building) {
      return res.status(409).send('ArmA3Sync repository ' + repository.name + ' is already building')
    }

    a3sync.build(repository.name, manager.getServers(), mods).catch(function () {})
    res.status(202).send()
  })

  return router
}
