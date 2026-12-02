require('jquery.iframe-transport')

require('bootstrap/dist/css/bootstrap.css')
require('ladda/dist/ladda-themeless.min.css')
require('sweetalert/dist/sweetalert.css')
require('../css/styles.css')

// Set the theme before the page is rendered to avoid a flash of the light theme
require('app/theme').init()

require(['jquery', 'bootstrap', 'backbone', 'app/router'], function ($, Bootstrap, Backbone, Router) {
  return new Router()
})
