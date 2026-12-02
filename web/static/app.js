

function oreonParseJwtPayload(token) {
  if (!token || typeof token !== 'string') return null;
  var parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    var raw = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    while (raw.length % 4 !== 0) raw += '=';
    var json = atob(raw);
    return JSON.parse(json);
  } catch (e) {
    return null;
  }
}

function oreonNormalizeApiErrorDetail(detail, status, statusText) {
  var st = (statusText && String(statusText).trim()) ? String(statusText).trim() : '';
  var code = typeof status === 'number' && status > 0 ? status : 0;
  var fallback = st || (code ? 'HTTP ' + code : 'Request failed');
  if (detail == null || detail === '') return fallback;
  if (typeof detail === 'string') {
    var s = detail.trim();
    return s || fallback;
  }
  if (Array.isArray(detail)) {
    var parts = [];
    for (var i = 0; i < detail.length; i++) {
      var x = detail[i];
      if (x == null) continue;
      if (typeof x === 'string') parts.push(x);
      else if (typeof x.msg === 'string') parts.push(x.msg);
      else {
        try {
          parts.push(JSON.stringify(x));
        } catch (_) {
          parts.push(String(x));
        }
      }
    }
    var joined = parts.join('; ').trim();
    return joined || fallback;
  }
  if (typeof detail === 'object') {
    if (typeof detail.msg === 'string' && detail.msg.trim()) return detail.msg.trim();
    if (typeof detail.message === 'string' && detail.message.trim()) return detail.message.trim();
    try {
      return JSON.stringify(detail);
    } catch (_) {
      return fallback;
    }
  }
  var asStr = String(detail).trim();
  return asStr || fallback;
}

window.oreonErrorMessage = function(e) {
  if (!e) return 'Unknown error';
  var m = e.message;
  if (m != null && String(m).trim() !== '') return String(m).trim();
  if (typeof e === 'string' && e.trim()) return e.trim();
  try {
    return JSON.stringify(e);
  } catch (_) {
    return String(e) || 'Unknown error';
  }
};

function oreonLoadStoredAuth(api) {
  api.token = localStorage.getItem('oreon_token') || '';
  api.username = localStorage.getItem('oreon_username') || '';
  api.role = localStorage.getItem('oreon_role') || '';
  if (api.token && !api.role) {
    var p = oreonParseJwtPayload(api.token);
    if (p && p.role) api.role = p.role;
  }
}

window.oreonApi = {
  base: (typeof API_BASE !== 'undefined' ? API_BASE : '') || '/api',
  token: '',
  username: '',
  role: '',
  setToken(t) {
    this.token = t || '';
    if (t) {
      localStorage.setItem('oreon_token', t);
    } else {
      localStorage.removeItem('oreon_token');
      localStorage.removeItem('oreon_role');
      localStorage.removeItem('oreon_username');
      this.role = '';
      this.username = '';
    }
  },
  afterLogin(data) {
    if (!data || !data.access_token) return;
    this.token = data.access_token;
    localStorage.setItem('oreon_token', data.access_token);
    this.username = (data.username != null && data.username !== '') ? data.username : '';
    this.role = (data.role != null && data.role !== '') ? data.role : '';
    if (this.username) localStorage.setItem('oreon_username', this.username);
    else localStorage.removeItem('oreon_username');
    if (this.role) localStorage.setItem('oreon_role', this.role);
    else {
      var p = oreonParseJwtPayload(this.token);
      if (p && p.role) {
        this.role = p.role;
        localStorage.setItem('oreon_role', this.role);
      } else localStorage.removeItem('oreon_role');
    }
  },
  isAdmin() {
    return this.role === 'admin';
  },
    async request(method, path, body) {
    const opts = { method, headers: {}, cache: 'no-store' };
    if (this.token) opts.headers['Authorization'] = 'Bearer ' + this.token;
    if (method === 'GET') {
      opts.headers['Cache-Control'] = 'no-cache';
      opts.headers['Pragma'] = 'no-cache';
    }
    if (body && typeof body === 'object' && !(body instanceof FormData)) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    } else if (body) opts.body = body;
    const r = await fetch(this.base + path, opts);
    if (r.status === 401) {
      this.setToken(null);
      window.dispatchEvent(new Event('auth-change'));
    }
    if (!r.ok) {
      const errBody = await r.json().catch(() => ({}));
      const raw = errBody && errBody.detail !== undefined ? errBody.detail : errBody && errBody.message;
      const msg = oreonNormalizeApiErrorDetail(raw, r.status, r.statusText);
      throw new Error(msg);
    }
    const text = await r.text();
    if (r.status === 204 || !text || !text.trim()) return null;
    const ct = r.headers.get('Content-Type');
    if (ct && ct.includes('application/json')) {
      try { return JSON.parse(text); } catch (_) { return null; }
    }
    return text || null;
  },
  get(path) { return this.request('GET', path); },
  post(path, body) { return this.request('POST', path, body); },
  patch(path, body) { return this.request('PATCH', path, body); },
  delete(path) { return this.request('DELETE', path); },
};

oreonLoadStoredAuth(window.oreonApi);

window.oreonBindTableSelection = function(tbody, opts) {
  if (!tbody || !opts) return { refresh: function() {}, getSelectedIds: function() { return []; } };
  var rowSel = opts.rowCheckboxSelector || '.row-cb';
  var selectAll = opts.selectAll;
  var bulkBar = opts.bulkBar;
  var onSelectionChange = opts.onSelectionChange;

  function getSelectedIds() {
    var ids = [];
    tbody.querySelectorAll(rowSel + ':checked').forEach(function(cb) {
      var id = cb.getAttribute('data-id');
      if (id != null && id !== '') ids.push(id);
    });
    return ids;
  }

  function refresh() {
    var ids = getSelectedIds();
    if (selectAll) {
      var all = tbody.querySelectorAll(rowSel);
      var n = all.length;
      var c = tbody.querySelectorAll(rowSel + ':checked').length;
      selectAll.checked = n > 0 && c === n;
    }
    if (bulkBar) {
      if (ids.length === 0) {
        bulkBar.classList.remove('is-visible');
      } else {
        bulkBar.classList.add('is-visible');
        var cnt = bulkBar.querySelector('.bulk-selection-count');
        if (cnt) cnt.textContent = ids.length + ' selected';
        var btns = bulkBar.querySelector('.bulk-selection-buttons');
        if (btns) {
          btns.innerHTML = '';
          if (onSelectionChange) onSelectionChange(ids, btns);
        }
      }
    }
  }

  function nameRowChecks() {
    tbody.querySelectorAll(rowSel).forEach(function(cb) {
      if (cb.getAttribute('aria-label') || (cb.labels && cb.labels.length)) return;
      var id = cb.getAttribute('data-id') || '';
      var tr = cb.closest('tr');
      var text = '';
      if (tr) {
        var cells = tr.querySelectorAll('td');
        for (var i = 0; i < cells.length; i++) {
          if (cells[i].contains(cb)) continue;
          text = (cells[i].textContent || '').replace(/\s+/g, ' ').trim();
          if (text) break;
        }
      }
      cb.setAttribute('aria-label', text ? ('Select ' + text) : ('Select row ' + id));
    });
  }
  nameRowChecks();
  if (window.MutationObserver) {
    var rowObserver = new MutationObserver(nameRowChecks);
    rowObserver.observe(tbody, { childList: true, subtree: true });
  }
  tbody.addEventListener('change', function(e) {
    if (e.target && e.target.matches && e.target.matches(rowSel)) refresh();
  });
  if (selectAll) {
    selectAll.addEventListener('change', function() {
      tbody.querySelectorAll(rowSel).forEach(function(cb) { cb.checked = selectAll.checked; });
      refresh();
    });
  }

  return { refresh: refresh, getSelectedIds: getSelectedIds };
};

window.oreonWithLoading = function(btn, asyncFn) {
  if (!btn) return asyncFn();
  var orig = btn.textContent;
  btn.disabled = true;
  btn.classList.add('loading');
  btn.textContent = orig + ' ';
  return asyncFn().finally(function() {
    btn.disabled = false;
    btn.classList.remove('loading');
    btn.textContent = orig;
  });
};

window.oreonDebounce = function(fn, ms) {
  var t;
  return function() {
    var ctx = this;
    var args = arguments;
    clearTimeout(t);
    t = setTimeout(function() {
      fn.apply(ctx, args);
    }, ms);
  };
};

window.oreonUI = (function() {
  let confirmResolve = null;
  function ensureShell() {
    if (document.getElementById('global-confirm-modal')) return;
    const wrapper = document.createElement('div');
    wrapper.innerHTML = ''
      + '<div id="global-confirm-modal" class="modal" role="dialog" aria-modal="true" aria-labelledby="confirm-title">'
      + '  <div class="modal-content">'
      + '    <h3 id="confirm-title">Confirm</h3>'
      + '    <p id="confirm-message" style="margin:0 0 1rem;"></p>'
      + '    <div class="modal-actions" style="justify-content:flex-end;">'
      + '      <button type="button" class="btn" id="confirm-cancel-btn">Cancel</button>'
      + '      <button type="button" class="btn primary" id="confirm-ok-btn">OK</button>'
      + '    </div>'
      + '  </div>'
      + '</div>'
      + '<div id="password-modal" class="modal" role="dialog" aria-modal="true" aria-labelledby="password-title">'
      + '  <div class="modal-content">'
      + '    <h3 id="password-title">Change password</h3>'
      + '    <div class="form-group"><label for="pw-current">Current password</label><input type="password" id="pw-current" autocomplete="current-password"></div>'
      + '    <div class="form-group"><label for="pw-new">New password</label><input type="password" id="pw-new" autocomplete="new-password"></div>'
      + '    <div class="form-group"><label for="pw-confirm">Confirm new password</label><input type="password" id="pw-confirm" autocomplete="new-password"></div>'
      + '    <p id="pw-note" style="color:var(--text-muted);min-height:1.2em;"></p>'
      + '    <div class="modal-actions" style="justify-content:flex-end;">'
      + '      <button type="button" class="btn" id="pw-cancel-btn">Cancel</button>'
      + '      <button type="button" class="btn primary" id="pw-ok-btn">Save</button>'
      + '    </div>'
      + '  </div>'
      + '</div>'
      + '<div id="login-modal" class="modal" role="dialog" aria-modal="true" aria-labelledby="login-title">'
      + '  <div class="modal-content">'
      + '    <h3 id="login-title">Login</h3>'
      + '    <form id="login-form" autocomplete="on" onsubmit="return false;">'
      + '    <div class="form-group"><label for="login-username">Username</label><input type="text" id="login-username" name="username" autocomplete="username"></div>'
      + '    <div class="form-group"><label for="login-password">Password</label><input type="password" id="login-password" name="password" autocomplete="current-password"></div>'
      + '    </form>'
      + '    <div class="modal-actions" style="justify-content:flex-end;">'
      + '      <button type="button" class="btn" id="login-cancel-btn">Cancel</button>'
      + '      <button type="button" class="btn primary" id="login-ok-btn">Login</button>'
      + '    </div>'
      + '  </div>'
      + '</div>';
    document.body.appendChild(wrapper);
    const cm = document.getElementById('global-confirm-modal');
    const btnOk = document.getElementById('confirm-ok-btn');
    const btnCancel = document.getElementById('confirm-cancel-btn');
    function close(val) {
      cm.classList.remove('open');
      const r = confirmResolve;
      confirmResolve = null;
      if (r) r(val);
    }
    btnOk.addEventListener('click', function() { close(true); });
    btnCancel.addEventListener('click', function() { close(false); });
    cm.addEventListener('click', function(e) { if (e.target === cm) close(false); });
  }
  function confirm(message, title) {
    ensureShell();
    return new Promise(function(resolve) {
      confirmResolve = resolve;
      const cm = document.getElementById('global-confirm-modal');
      document.getElementById('confirm-title').textContent = title || 'Confirm';
      document.getElementById('confirm-message').textContent = message || '';
      cm.classList.add('open');
    });
  }
  function openLogin() {
    ensureShell();
    const lm = document.getElementById('login-modal');
    const u = document.getElementById('login-username');
    const p = document.getElementById('login-password');
    lm.classList.add('open');
    u.value = '';
    p.value = '';
    u.focus();
  }
  function closeLogin() {
    const lm = document.getElementById('login-modal');
    if (lm) lm.classList.remove('open');
  }
  function openPassword() {
    ensureShell();
    var modal = document.getElementById('password-modal');
    document.getElementById('pw-current').value = '';
    document.getElementById('pw-new').value = '';
    document.getElementById('pw-confirm').value = '';
    document.getElementById('pw-note').textContent = '';
    modal.classList.add('open');
    document.getElementById('pw-current').focus();
  }
  function closePassword() {
    var modal = document.getElementById('password-modal');
    if (modal) modal.classList.remove('open');
  }
  return { confirm, openLogin, closeLogin, openPassword, closePassword };
})();

function updateAuthUI() {
  const token = window.oreonApi.token;
  const btnLogin = document.getElementById('btn-login');
  const btnLogout = document.getElementById('btn-logout');
  const userInfo = document.getElementById('user-info');
  if (btnLogin) btnLogin.style.display = token ? 'none' : 'inline-block';
  if (btnLogout) btnLogout.style.display = token ? 'inline-block' : 'none';
  var btnPw = document.getElementById('btn-password');
  if (btnPw) btnPw.style.display = token ? 'inline-block' : 'none';
  if (userInfo) {
    if (token) {
      var u = window.oreonApi.username || 'user';
      var r = window.oreonApi.role || '';
      userInfo.textContent = r ? '(' + u + ', ' + r + ')' : '(' + u + ')';
    } else userInfo.textContent = '';
  }
}

var OREON_NAV_ITEMS = [
  { href: '/', label: 'Dashboard', match: function(p) { return p === '/' || p === '/index.html'; } },
  { href: '/builds.html', label: 'Builds', match: function(p) { return p === '/builds.html' || p === '/build.html'; } },
  { href: '/iso-builds.html', label: 'ISO Builds', match: function(p) { return p === '/iso-builds.html' || p === '/iso-build.html'; } },
  { href: '/side-tags.html', label: 'Side Tags', match: function(p) { return p === '/side-tags.html' || p === '/side-tag.html'; } },
  { href: '/packages.html', label: 'Packages', match: function(p) { return p === '/packages.html'; } },
  { href: '/releases.html', label: 'Releases', match: function(p) { return p === '/releases.html'; } },
  { href: '/workers.html', label: 'Workers', match: function(p) { return p === '/workers.html'; } },
  { href: '/mock-environments.html', label: 'Mock', match: function(p) { return p === '/mock-environments.html'; } },
  { href: '/repos.html', label: 'Repositories', match: function(p) { return p === '/repos.html'; } },
  { href: '/promotions.html', label: 'Promotions', match: function(p) { return p === '/promotions.html'; } },
  { href: '/admin.html', label: 'Administration', match: function(p) { return p === '/admin.html'; } },
];

function oreonNavbarShouldSkip(header) {
  if (!header) return true;
  if (header.getAttribute('data-oreon-nav-skip') === '1') return true;
  var logo = header.querySelector('.header-logo');
  var src = logo && logo.getAttribute('src') ? logo.getAttribute('src') : '';
  if (src.indexOf('owdlogo') >= 0) return true;
  return false;
}

function oreonNavbarSearchQuery() {
  var el = document.getElementById('nav-search-q');
  if (el && el.value && String(el.value).trim()) return String(el.value).trim();
  try {
    return new URLSearchParams(window.location.search).get('q') || '';
  } catch (_) {
    return '';
  }
}

function oreonInitNavbar() {
  var header = document.querySelector('header.header');
  if (!header || oreonNavbarShouldSkip(header)) return;
  var nav = header.querySelector('nav');
  if (!nav) return;

  var path = window.location.pathname || '/';
  var searchQ = oreonNavbarSearchQuery();
  var parts = [];
  for (var i = 0; i < OREON_NAV_ITEMS.length; i++) {
    var item = OREON_NAV_ITEMS[i];
    if (item.auth && !(window.oreonApi && window.oreonApi.token)) continue;
    var active = item.match(path);
    parts.push(
      '<a href="' + item.href + '"' +
      (active ? ' class="active" aria-current="page"' : '') +
      '>' + item.label + '</a>'
    );
  }
  var qAttr = searchQ.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  parts.push(
    '<form class="navbar-search" action="/search.html" method="get">' +
    '<input type="search" name="q" id="nav-search-q" placeholder="Search" aria-label="Search" value="' + qAttr + '" autocomplete="off">' +
    '<button type="submit" class="btn">Go</button></form>'
  );
  parts.push(
    '<span id="auth-section">' +
    '<span id="user-info"></span>' +
    '<button id="btn-login" type="button">Login</button>' +
    '<button id="btn-password" type="button" style="display:none">Password</button>' +
    '<button id="btn-logout" type="button" style="display:none">Logout</button>' +
    '</span>'
  );
  nav.innerHTML = parts.join('');
}

window.oreonInitNavbar = oreonInitNavbar;

window.oreonPrefillUrlSearch = function(inputId, paramNames) {
  var names = paramNames || ['q', 'search'];
  var val = '';
  try {
    var params = new URLSearchParams(window.location.search);
    for (var i = 0; i < names.length; i++) {
      var v = params.get(names[i]);
      if (v && String(v).trim()) {
        val = String(v).trim();
        break;
      }
    }
  } catch (_) {}
  if (!val) return '';
  var el = document.getElementById(inputId);
  if (el) el.value = val;
  return val;
};

function oreonStatusIcon(status) {
  var s = String(status || 'pending').toLowerCase();
  var color = '#075985';
  var label = s;
  var body = '<circle cx="12" cy="12" r="5" fill="none" stroke="currentColor" stroke-width="2.2"/>';
  var spin = '';
  if (s === 'success' || s === 'ok' || s === 'signed' || s === 'idle' || s === 'complete' || s === 'closed') {
    color = '#0e5c30';
    body = '<path d="M5 12.5 9.2 16.5 19 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>';
  } else if (s === 'skipped') {
    color = '#0f5f56';
    body = '<path d="M7 6v12l6-6 6 6V6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/>';
  } else if (s === 'failed') {
    color = '#9f1d14';
    body = '<path d="M7 7l10 10M17 7 7 17" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>';
  } else if (s === 'cancelled' || s === 'canceled') {
    color = '#9a3412';
    body = '<circle cx="12" cy="12" r="7.2" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="M8.2 8.2 15.8 15.8" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>';
  } else if (s === 'running' || s === 'building' || s === 'busy') {
    color = '#1e40af';
    spin = ' st-spin';
    body = '<path d="M12 4.5a7.5 7.5 0 1 1-6.4 3.6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>';
  } else if (s === 'queued' || s === 'waiting_settle' || s === 'waiting') {
    color = '#6b4e00';
    body = '<circle cx="12" cy="12" r="7.2" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="M12 8v4.5l3 2" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>';
  } else if (s === 'blocked' || s === 'quarantined') {
    color = '#6b4e00';
    body = '<rect x="7" y="11" width="10" height="7.5" rx="1.2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M9 11V8.5a3 3 0 0 1 6 0V11" fill="none" stroke="currentColor" stroke-width="2"/>';
  } else if (s === 'pending' || s === 'free' || s === 'open') {
    color = '#075985';
    body = '<circle cx="12" cy="12" r="6.2" fill="none" stroke="currentColor" stroke-width="2.2"/>';
  }
  var safe = label.replace(/_/g, ' ');
  safe = safe.charAt(0).toUpperCase() + safe.slice(1);
  safe = safe.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  return '<span class="st-ico' + spin + '" style="color:' + color + '">' +
    '<svg viewBox="0 0 24 24" aria-hidden="true">' + body + '</svg>' +
    '<span class="st-label">' + safe + '</span></span>';
}

function oreonSigningKeyHtml(signingStatus) {
  var ss = (signingStatus || 'not_started').toLowerCase();
  if (ss === 'uploading') {
    ss = 'running';
  }
  var c = '#075985';
  var label = 'Pending';
  if (ss === 'running') {
    c = '#1e40af';
    label = 'Running';
  } else if (ss === 'signed') {
    c = '#0e5c30';
    label = 'Complete';
  } else if (ss === 'failed') {
    c = '#9f1d14';
    label = 'Failed';
  }
  function esc(s) {
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/"/g, '&quot;');
  }
  return (
    '<span class="oreon-controller-key st-ico" style="color:' + c + ';">' +
    '<svg viewBox="0 0 24 24" aria-hidden="true">' +
    '<circle cx="8.2" cy="10" r="3.1" fill="none" stroke="currentColor" stroke-width="2.2"/>' +
    '<path d="M11.1 10H19M15.6 10v2.4M18.6 10v2.4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>' +
    '</svg>' +
    '<span class="st-label">' + esc(label) + '</span></span>'
  );
}

function oreonJobDisplayStatus(job) {
  if (!job) return '';
  var d = job.display_status;
  if (d != null && String(d).trim() !== '') return String(d).trim().toLowerCase();
  return String(job.status || '').toLowerCase();
}

function oreonControllerKeyHtml(signingStatus) {
  return oreonSigningKeyHtml(signingStatus);
}
window.oreonSigningKeyHtml = oreonSigningKeyHtml;
window.oreonControllerKeyHtml = oreonControllerKeyHtml;
window.oreonJobDisplayStatus = oreonJobDisplayStatus;
window.oreonStatusIcon = oreonStatusIcon;

function oreonBindAuthButtons() {
  const btnLogin = document.getElementById('btn-login');
  const btnLogout = document.getElementById('btn-logout');
  const btnPw = document.getElementById('btn-password');
  if (btnLogin && !btnLogin.dataset.bound) {
    btnLogin.dataset.bound = '1';
    btnLogin.addEventListener('click', function() {
      window.oreonUI.openLogin();
      const btnOk = document.getElementById('login-ok-btn');
      const btnCancel = document.getElementById('login-cancel-btn');
      const u = document.getElementById('login-username');
      const p = document.getElementById('login-password');
      function cleanup() {
        btnOk.removeEventListener('click', onOk);
        btnCancel.removeEventListener('click', onCancel);
      }
      function onOk() {
        const user = (u.value || '').trim();
        const pass = (p.value || '').trim();
        if (!user || !pass) return;
        window.oreonApi.post('/auth/login', { username: user, password: pass })
          .then(function(data) {
            window.oreonApi.afterLogin(data);
            cleanup();
            window.oreonUI.closeLogin();
            updateAuthUI();
            window.dispatchEvent(new Event('auth-change'));
          })
          .catch(function(e) {
            alert('Login failed: ' + e.message);
          });
      }
      function onCancel() {
        cleanup();
        window.oreonUI.closeLogin();
      }
      btnOk.addEventListener('click', onOk);
      btnCancel.addEventListener('click', onCancel);
    });
  }
  if (btnLogout && !btnLogout.dataset.bound) {
    btnLogout.dataset.bound = '1';
    btnLogout.addEventListener('click', function() {
      window.oreonApi.setToken(null);
      updateAuthUI();
      window.dispatchEvent(new Event('auth-change'));
    });
  }
  if (btnPw && !btnPw.dataset.bound) {
    btnPw.dataset.bound = '1';
    btnPw.addEventListener('click', function() {
      window.oreonUI.openPassword();
      var btnOk = document.getElementById('pw-ok-btn');
      var btnCancel = document.getElementById('pw-cancel-btn');
      function cleanup() {
        btnOk.removeEventListener('click', onOk);
        btnCancel.removeEventListener('click', onCancel);
      }
      function onOk() {
        var cur = document.getElementById('pw-current').value;
        var next = document.getElementById('pw-new').value;
        var again = document.getElementById('pw-confirm').value;
        var note = document.getElementById('pw-note');
        if (!cur || !next) { note.textContent = 'Fill in the current and new password.'; return; }
        if (next.length < 8) { note.textContent = 'New password needs at least 8 characters.'; return; }
        if (next !== again) { note.textContent = 'New password does not match.'; return; }
        note.textContent = '';
        window.oreonApi.post('/accounts/me/password', { current_password: cur, new_password: next })
          .then(function() {
            cleanup();
            window.oreonUI.closePassword();
            alert('Password changed');
          })
          .catch(function(e) {
            note.textContent = e.message || 'Could not change password';
          });
      }
      function onCancel() {
        cleanup();
        window.oreonUI.closePassword();
      }
      btnOk.addEventListener('click', onOk);
      btnCancel.addEventListener('click', onCancel);
    });
  }
}

var oreonFieldSeq = 0;
function oreonWireLabels(root) {
  (root || document).querySelectorAll('label').forEach(function(label) {
    if (label.getAttribute('for') || label.querySelector('input, select, textarea, button')) return;
    var next = label.nextElementSibling;
    if (!next) return;
    var field = null;
    if (next.matches && next.matches('input, select, textarea')) field = next;
    else if (next.matches && next.matches('.search-select')) field = next.querySelector('.search-select-trigger, button, input, select, textarea');
    else if (next.matches && next.matches('div')) {
      var many = next.querySelectorAll('input, select, textarea');
      if (many.length > 1) {
        if (!label.id) { oreonFieldSeq += 1; label.id = 'field-label-' + oreonFieldSeq; }
        next.setAttribute('role', 'group');
        next.setAttribute('aria-labelledby', label.id);
        return;
      }
      if (many.length === 1) field = many[0];
    }
    if (!field) return;
    if (!field.id) { oreonFieldSeq += 1; field.id = 'field-' + oreonFieldSeq; }
    label.setAttribute('for', field.id);
  });
  document.querySelectorAll('select').forEach(function(sel) {
    var named = sel.getAttribute('aria-label') || sel.getAttribute('title') || (sel.labels && sel.labels.length);
    if (named) return;
    if (sel.classList.contains('page-size')) sel.setAttribute('aria-label', 'Items per page');
    else if (sel.id === 'release-filter') sel.setAttribute('aria-label', 'Release');
  });
  document.querySelectorAll('.search-select').forEach(function(box) {
    var trigger = box.querySelector('.search-select-trigger');
    var panel = box.querySelector('.search-select-panel');
    var list = box.querySelector('.search-select-list');
    var search = box.querySelector('.search-select-search');
    if (trigger) {
      trigger.setAttribute('aria-haspopup', 'listbox');
      trigger.setAttribute('aria-expanded', box.classList.contains('open') ? 'true' : 'false');
      if (panel) {
        if (!panel.id) panel.id = trigger.id ? trigger.id + '-panel' : '';
        if (panel.id) trigger.setAttribute('aria-controls', panel.id);
      }
    }
    if (list) {
      if (!list.getAttribute('role')) list.setAttribute('role', 'listbox');
      if (!list.getAttribute('aria-label') && !list.getAttribute('aria-labelledby')) {
        var groupLabel = box.closest('.form-group') && box.closest('.form-group').querySelector('label');
        if (groupLabel && (groupLabel.textContent || '').trim()) {
          if (!groupLabel.id) { oreonFieldSeq += 1; groupLabel.id = 'field-label-' + oreonFieldSeq; }
          list.setAttribute('aria-labelledby', groupLabel.id);
        } else if (trigger && (trigger.textContent || '').trim()) {
          list.setAttribute('aria-label', trigger.textContent.trim());
        }
      }
    }
    if (search && !search.getAttribute('aria-label')) search.setAttribute('aria-label', search.getAttribute('placeholder') || 'Search');
    box.querySelectorAll('.search-select-option[data-id]').forEach(oreonArmOption);
  });
  document.querySelectorAll('button[title]').forEach(function(btn) {
    if (btn.getAttribute('aria-label')) return;
    var text = (btn.textContent || '').replace(/\s+/g, '');
    if (text && text.length <= 2) btn.setAttribute('aria-label', btn.getAttribute('title'));
  });
}
function oreonArmOption(opt) {
  if (!opt || opt.dataset.kb === '1') return;
  opt.dataset.kb = '1';
  opt.setAttribute('role', 'option');
  opt.tabIndex = 0;
  opt.addEventListener('keydown', function(e) {
    var items = [];
    if (opt.parentElement) {
      items = Array.prototype.filter.call(opt.parentElement.children, function(n) {
        return n.classList && n.classList.contains('search-select-option') && n.getAttribute('data-id');
      });
    }
    var i = items.indexOf(opt);
    if (e.key === 'ArrowDown' && items[i + 1]) { e.preventDefault(); items[i + 1].focus(); }
    else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (items[i - 1]) items[i - 1].focus();
      else {
        var search = opt.closest('.search-select') && opt.closest('.search-select').querySelector('.search-select-search');
        if (search) search.focus();
      }
    } else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); opt.click(); }
  });
}
function oreonA11yChrome() {
  var main = document.querySelector('main');
  if (main && !main.id) main.id = 'main';
  if (main && !main.hasAttribute('tabindex')) main.tabIndex = -1;
  if (main && !document.querySelector('.skip-link')) {
    var skip = document.createElement('a');
    skip.className = 'skip-link';
    skip.href = '#' + main.id;
    skip.textContent = 'Skip to main content';
    document.body.insertBefore(skip, document.body.firstChild);
  }
  var footer = document.querySelector('footer');
  if (!footer) {
    footer = document.createElement('footer');
    footer.className = 'footer';
    document.body.appendChild(footer);
  }
  if (!footer.querySelector('a[href="/accessibility.html"]')) {
    if ((footer.textContent || '').trim()) footer.appendChild(document.createTextNode(' '));
    var link = document.createElement('a');
    link.href = '/accessibility.html';
    link.textContent = 'Accessibility';
    footer.appendChild(link);
  }
  if (!document.getElementById('motion-pause')) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'motion-pause';
    btn.className = 'btn';
    if (window.localStorage && localStorage.getItem('oreon-motion-paused') === '1') document.body.classList.add('motion-paused');
    function syncMotion() {
      var paused = document.body.classList.contains('motion-paused');
      btn.setAttribute('aria-pressed', paused ? 'true' : 'false');
      btn.textContent = paused ? 'Motion paused' : 'Pause motion';
    }
    btn.addEventListener('click', function() {
      document.body.classList.toggle('motion-paused');
      if (window.localStorage) localStorage.setItem('oreon-motion-paused', document.body.classList.contains('motion-paused') ? '1' : '0');
      syncMotion();
    });
    footer.appendChild(btn);
    syncMotion();
  }
  oreonWireLabels(document);
}
var oreonDialogReturn = null;
function oreonDialogNodes(modal) {
  return Array.prototype.filter.call(modal.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'), function(el) {
    return !el.closest('[hidden]') && el.offsetParent !== null;
  });
}
function oreonDialogOpened(modal) {
  if (!modal || modal.dataset.oreonOpen === '1') return;
  modal.dataset.oreonOpen = '1';
  if (!modal.getAttribute('role')) modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  var heading = modal.querySelector('h1, h2, h3, h4');
  if (heading && !modal.getAttribute('aria-label')) {
    if (!heading.id) heading.id = (modal.id || 'dialog') + '-heading';
    if (!modal.getAttribute('aria-labelledby')) modal.setAttribute('aria-labelledby', heading.id);
  }
  oreonWireLabels(modal);
  var nodes = oreonDialogNodes(modal);
  if (nodes.length && !modal.contains(document.activeElement)) nodes[0].focus();
}
function oreonDialogClosed(modal) {
  if (!modal || modal.dataset.oreonOpen !== '1') return;
  modal.dataset.oreonOpen = '0';
  var back = oreonDialogReturn;
  oreonDialogReturn = null;
  if (back && typeof back.focus === 'function' && document.contains(back) && !modal.contains(back)) back.focus();
}
function oreonWatchDialogs() {
  if (!window.MutationObserver || !document.body) return;
  var observer = new MutationObserver(function(records) {
    records.forEach(function(rec) {
      if (rec.type === 'attributes' && rec.attributeName === 'class') {
        var el = rec.target;
        var dialog = el.classList && (el.classList.contains('modal') || el.id === 'edit-modal-overlay');
        if (dialog) {
          if (el.classList.contains('open')) oreonDialogOpened(el);
          else oreonDialogClosed(el);
        }
      }
      if (rec.type === 'childList') {
        rec.addedNodes.forEach(function(node) {
          if (!node.querySelectorAll) return;
          if (node.matches && node.matches('.search-select-option[data-id]')) oreonArmOption(node);
          node.querySelectorAll('.search-select-option[data-id]').forEach(oreonArmOption);
          oreonWireLabels(node.nodeType === 1 ? node : document);
        });
      }
    });
  });
  observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
  document.addEventListener('focusin', function(e) {
    var t = e.target;
    if (!t || !t.closest) return;
    if (t.closest('.modal.open, #edit-modal-overlay.open')) return;
    oreonDialogReturn = t;
  });
  document.addEventListener('keydown', function(e) {
    var menu = document.querySelector('.search-select.open');
    if (e.key === 'Escape' && menu) {
      e.preventDefault();
      e.stopPropagation();
      menu.classList.remove('open');
      var trigger = menu.querySelector('.search-select-trigger');
      if (trigger) {
        trigger.setAttribute('aria-expanded', 'false');
        trigger.focus();
      }
      return;
    }
    var modal = document.querySelector('.modal.open, #edit-modal-overlay.open');
    if (!modal) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      var cancel = modal.querySelector('[id$="cancel-btn"], [id$="-cancel"], #btn-edit-cancel');
      if (cancel) cancel.click();
      else modal.classList.remove('open');
      return;
    }
    if (e.key !== 'Tab') return;
    var nodes = oreonDialogNodes(modal);
    if (!nodes.length) { e.preventDefault(); return; }
    var first = nodes[0];
    var last = nodes[nodes.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }, true);
  document.addEventListener('click', function() {
    setTimeout(function() { oreonWireLabels(document); }, 0);
  });
}

document.addEventListener('DOMContentLoaded', function() {
  oreonA11yChrome();
  oreonWatchDialogs();
  oreonInitNavbar();
  oreonLoadStoredAuth(window.oreonApi);
  updateAuthUI();
  oreonBindAuthButtons();
  oreonWireLabels(document);
  window.addEventListener('auth-change', function() {
    oreonLoadStoredAuth(window.oreonApi);
    oreonInitNavbar();
    updateAuthUI();
    oreonBindAuthButtons();
    oreonWireLabels(document);
  });
});
