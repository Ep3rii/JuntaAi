/* JuntaAí — tema antes da primeira pintura (feature 007).
 * Script clássico no <head>, antes de css/app.css. Espelha public/js/theme.js (parsePreference,
 * preferenceFromUrl, readPreference, resolveTheme); o teste de paridade confere as duas versões.
 * Contrato: specs/007-tema-claro-escuro/contracts/appearance-ui.md › public/js/theme-boot.js.
 * Nunca lança; em qualquer erro, aplica o tema claro com preferência automática. */
(function () {
  var KEY = 'juntaai.theme';
  var BG = { light: '#F4F1EA', dark: '#141B2D' };
  var w = window;

  function valid(v) {
    return v === 'auto' || v === 'light' || v === 'dark';
  }

  function storages() {
    var list = [];
    try {
      list.push(w.localStorage);
    } catch (e) {
      list.push(null);
    }
    try {
      list.push(w.sessionStorage);
    } catch (e) {
      list.push(null);
    }
    return list;
  }

  function fromUrl() {
    try {
      if (typeof URLSearchParams !== 'function') return null;
      var values = new URLSearchParams(String(w.location.search || '')).getAll('theme');
      if (values.length !== 1) return null;
      return valid(values[0]) ? values[0] : null;
    } catch (e) {
      return null;
    }
  }

  function readStored(list) {
    for (var i = 0; i < list.length; i++) {
      try {
        var v = list[i] ? list[i].getItem(KEY) : null;
        if (valid(v)) return v;
      } catch (e) {
        /* bloqueado: tenta o próximo */
      }
    }
    return 'auto';
  }

  function write(list, pref) {
    for (var i = 0; i < list.length; i++) {
      try {
        if (!list[i]) continue;
        list[i].setItem(KEY, pref);
        return;
      } catch (e) {
        // Cota cheia com leitura ainda funcionando: apaga o valor antigo para ele não voltar.
        try {
          list[i].removeItem(KEY);
        } catch (e2) {
          /* ignorado */
        }
      }
    }
  }

  function systemDark() {
    if (typeof w.__juntaaiSystemDark === 'boolean') return w.__juntaaiSystemDark;
    try {
      if (typeof w.matchMedia === 'function') return !!w.matchMedia('(prefers-color-scheme: dark)').matches;
    } catch (e) {
      /* sem informação */
    }
    return false;
  }

  function apply(pref, theme) {
    w.__juntaaiTheme = { preference: pref, theme: theme };
    var root = document.documentElement;
    root.setAttribute('data-theme', theme);
    root.setAttribute('data-theme-pref', pref);
    root.style.colorScheme = theme;
    root.style.backgroundColor = BG[theme];
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', BG[theme]);
  }

  try {
    var list = storages();
    var url = fromUrl();
    var pref = url || readStored(list);
    if (url) write(list, url);
    var theme = pref === 'light' || pref === 'dark' ? pref : systemDark() ? 'dark' : 'light';
    apply(pref, theme);
  } catch (e) {
    try {
      apply('auto', 'light');
    } catch (e2) {
      try {
        w.__juntaaiTheme = { preference: 'auto', theme: 'light' };
      } catch (e3) {
        /* nada mais a fazer */
      }
    }
  }
})();

/* Movimento antes da primeira pintura (feature 008, T002/T009): `<html data-motion="reduce|full">`.
 * `reduce` quando o aparelho pede menos movimento (prefers-reduced-motion: reduce) OU a opção do app
 * `juntaai.reduceMotion` vale "1". Acompanha a mudança do ajuste do aparelho. Espelha
 * resolveMotion/readReduceMotion de public/js/motion-core.js (tests/motion-prefs.test.js).
 * `#motion=reduce` na URL (playerUrl, vindo da central do app, que é outra origem) liga a opção aqui:
 * grava a chave e marca `window.__juntaaiReduceMotion`, que vale mesmo com o armazenamento bloqueado.
 * Contrato: specs/008-animacoes/contracts/motion-ui.md › Atributos na raiz. Nunca lança. */
(function () {
  var KEY = 'juntaai.reduceMotion';
  var w = window;
  var mql = null;

  function adoptFromUrl() {
    try {
      if (w.location.hash !== '#motion=reduce') return;
      w.__juntaaiReduceMotion = true;
      w.localStorage.setItem(KEY, '1');
    } catch (e) {
      /* armazenamento bloqueado: vale só nesta página */
    }
  }

  function appReduce() {
    if (w.__juntaaiReduceMotion === true) return true;
    try {
      return w.localStorage.getItem(KEY) === '1';
    } catch (e) {
      return false;
    }
  }

  function osReduce() {
    try {
      return !!(mql && mql.matches);
    } catch (e) {
      return false;
    }
  }

  function apply() {
    try {
      document.documentElement.setAttribute('data-motion', osReduce() || appReduce() ? 'reduce' : 'full');
    } catch (e) {
      /* sem documento: nada a fazer */
    }
  }

  try {
    if (typeof w.matchMedia === 'function') mql = w.matchMedia('(prefers-reduced-motion: reduce)');
  } catch (e) {
    mql = null;
  }
  adoptFromUrl();
  apply();
  try {
    if (mql && typeof mql.addEventListener === 'function') mql.addEventListener('change', apply);
    else if (mql && typeof mql.addListener === 'function') mql.addListener(apply);
  } catch (e) {
    /* sem aviso de mudança: vale o valor lido agora */
  }
})();
