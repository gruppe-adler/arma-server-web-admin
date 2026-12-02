var Backbone = require('backbone')

var Mod = require('app/models/mod')

module.exports = Backbone.Collection.extend({
  comparator: function (a, b) {
    return a.get('name').toLowerCase().localeCompare(b.get('name').toLowerCase())
  },
  // Servers saved before mod ids were launch paths use ids relative to modsPath
  findMod: function (id) {
    return this.get(id) || this.find(function (mod) {
      return mod.get('legacyId') === id
    })
  },
  model: Mod,
  url: '/api/mods/'
})
