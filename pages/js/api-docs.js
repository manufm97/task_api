const API_DOCS_LANGUAGES = {
    en: 'English',
    es: 'Castellano',
    gl: 'Galego',
    eu: 'Euskara',
    ca: 'Català',
    'ca-valencia': 'Valencià',
    pt: 'Português',
    fr: 'Français',
    it: 'Italiano',
    de: 'Deutsch',
    nl: 'Nederlands',
    ru: 'Русский'
};

const currentLang = location.pathname.split('/').pop();
let dictionary = {};
let observer = null;

function translate(value) {
    return dictionary[value] || value;
}

function translateTextNodes(root) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);

    nodes.forEach(node => {
        const parent = node.parentElement;
        if (!parent || parent.closest('script, style, textarea, input')) return;

        const key = node.nodeValue.trim();
        const translated = key && dictionary[key];
        if (translated) node.nodeValue = node.nodeValue.replace(key, translated);
    });
}

function translateTitles(root) {
    root.querySelectorAll('[title]').forEach(element => {
        const translated = dictionary[element.getAttribute('title').trim()];
        if (translated) element.setAttribute('title', translated);
    });
}

function ensureLanguageSelector() {
    const topbar = document.querySelector('.topbar .topbar-wrapper');
    if (!topbar || topbar.querySelector('.lang-dropdown')) return;

    const options = Object.entries(API_DOCS_LANGUAGES).map(([code, name]) => `
        <button type="button" class="lang-option${code === currentLang ? ' active' : ''}" role="option"
            aria-selected="${code === currentLang}" data-lang="${code}">
            <img class="lang-flag" src="/pages/flags/${code}.svg" alt="">
            <span>${name}</span>
        </button>`).join('');

    topbar.insertAdjacentHTML('beforeend', `
        <div class="lang-dropdown">
            <button type="button" class="lang-trigger" aria-label="Language" aria-haspopup="listbox" aria-expanded="false">
                <img class="lang-flag" src="/pages/flags/${currentLang}.svg" alt="${currentLang}">
            </button>
            <div class="lang-menu" role="listbox" hidden>${options}</div>
        </div>`);
}

function refresh() {
    observer.disconnect();
    translateTextNodes(document.body);
    translateTitles(document.body);
    ensureLanguageSelector();
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
}

function SwaggerI18nPlugin() {
    return {
        afterLoad() {
            observer = new MutationObserver(refresh);
            fetch(`/locales/${currentLang}.json`)
                .then(response => response.json())
                .then(json => {
                    dictionary = json.swagger?.ui || {};
                    refresh();
                });
        }
    };
}

function closeLanguageMenu() {
    document.querySelectorAll('.lang-menu').forEach(menu => { menu.hidden = true; });
    document.querySelectorAll('.lang-trigger').forEach(trigger => trigger.setAttribute('aria-expanded', 'false'));
}

document.addEventListener('click', event => {
    const trigger = event.target.closest('.lang-trigger');
    if (trigger) {
        const menu = trigger.parentElement.querySelector('.lang-menu');
        const willOpen = menu.hidden;
        closeLanguageMenu();
        menu.hidden = !willOpen;
        trigger.setAttribute('aria-expanded', String(willOpen));
        return;
    }

    const option = event.target.closest('.lang-option');
    if (option && option.dataset.lang !== currentLang) {
        localStorage.setItem('lang', option.dataset.lang);
        location.href = `/api-docs/${option.dataset.lang}`;
        return;
    }

    if (!event.target.closest('.lang-dropdown')) closeLanguageMenu();
});

document.addEventListener('keydown', event => {
    if (event.key === 'Escape') closeLanguageMenu();
});

window.ui = SwaggerUIBundle({
    url: `/api-docs/swagger.json?lang=${currentLang}`,
    dom_id: '#swagger-ui',
    deepLinking: true,
    presets: [SwaggerUIBundle.presets.apis, SwaggerUIStandalonePreset],
    layout: 'StandaloneLayout',
    plugins: [SwaggerI18nPlugin],
    requestInterceptor: request => {
        request.headers['Accept-Language'] = currentLang;
        return request;
    }
});
