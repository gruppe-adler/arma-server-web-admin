var Backbone = require('backbone')

// ArmA3Sync repositories, status is sent over the socket
module.exports = Backbone.Collection.extend({
  model: Backbone.Model.extend({
    defaults: {
      autoconfigUrl: '',
      buildDate: null,
      building: false,
      built: false,
      error: null,
      name: '',
      revision: null,
      url: ''
    },
    idAttribute: 'name'
  }),
  url: '/api/a3sync/'
})
