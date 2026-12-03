// Command line arguments of arma-server's Server.start() and Headless.start() on linux, for launchers
// other than its child processes. Keep in step with node_modules/arma-server/src.

module.exports.server = function (server) {
  var options = server.options
  var args = []

  if (options.mods && options.mods.length) {
    args.push(server.makeModsParameter())
  }

  if (options.parameters) {
    args = args.concat(options.parameters)
  }

  if (options.port) {
    args.push(server.makePortParameter())
  }

  if (options.serverMods && options.serverMods.length) {
    args.push(server.makeServerModsParameter())
  }

  if (options.filePatching) {
    args.push('-filePatching')
  }

  args.push(server.makeConfigParameter())

  return args
}

module.exports.headless = function (headless) {
  var options = headless.options
  var args = []

  if (options.host) {
    args.push(headless.makeHostParameter())
  }

  if (options.mods && options.mods.length) {
    args.push(headless.makeModsParameter())
  }

  if (options.password) {
    args.push(headless.makePasswordParameter())
  }

  if (options.parameters) {
    args = args.concat(options.parameters)
  }

  if (options.port) {
    args.push(headless.makePortParameter())
  }

  if (options.filePatching) {
    args.push('-filePatching')
  }

  args.push('-client')

  return args
}
