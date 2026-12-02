var _ = require('lodash')

var LocalMods = require('./local_mods')

var Settings = function (config) {
  this.config = config
}

// Steam Workshop mods and SteamCMD installs need a steam config, local mods are used without
Settings.workshopEnabled = function (config) {
  return !!config.steam && config.steam.enabled !== false
}

// Repository URL with trailing slash, files of the repository are relative to it
Settings.repositoryUrl = function (url) {
  url = url || ''
  return url.endsWith('/') ? url : url + '/'
}

// ArmA3Sync repositories players can add to the ArmA3Sync client
Settings.a3syncRepositories = function (config) {
  return (config.a3sync || []).map(function (repository) {
    var url = Settings.repositoryUrl(repository.url)
    return {
      autoconfigUrl: url + '.a3s/autoconfig',
      name: repository.name,
      url: url
    }
  })
}

Settings.prototype.getPublicSettings = function () {
  return Object.assign(_.pick(this.config, ['game', 'path', 'type']), {
    a3sync: Settings.a3syncRepositories(this.config),
    modFolders: LocalMods.sources(this.config).map(function (source) {
      return { id: source.id, label: source.label }
    }),
    workshop: Settings.workshopEnabled(this.config)
  })
}

module.exports = Settings
