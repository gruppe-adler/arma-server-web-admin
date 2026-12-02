// Color theme: 'system' follows the operating system, 'light' and 'dark' are fixed
var storageKey = 'theme'
var preferences = ['system', 'light', 'dark']
var media = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null
var current = load()

function load () {
  try {
    var stored = window.localStorage.getItem(storageKey)
    if (preferences.indexOf(stored) !== -1) {
      return stored
    }
  } catch (err) {
    // Storage can be blocked, fall back to the system theme
  }

  return 'system'
}

function save (pref) {
  try {
    if (pref === 'system') {
      window.localStorage.removeItem(storageKey)
    } else {
      window.localStorage.setItem(storageKey, pref)
    }
  } catch (err) {
    // Storage can be blocked, the choice then lasts until the page is reloaded
  }
}

function apply () {
  var theme = current === 'system' ? (media && media.matches ? 'dark' : 'light') : current
  document.documentElement.setAttribute('data-theme', theme)
}

function get () {
  return current
}

function set (pref) {
  if (preferences.indexOf(pref) === -1) {
    return
  }

  current = pref
  save(pref)
  apply()
}

function init () {
  if (media) {
    var onChange = function () {
      if (current === 'system') {
        apply()
      }
    }

    if (media.addEventListener) {
      media.addEventListener('change', onChange)
    } else if (media.addListener) {
      media.addListener(onChange)
    }
  }

  apply()
}

module.exports = {
  get: get,
  init: init,
  set: set
}
