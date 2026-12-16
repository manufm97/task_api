const SUPPORTED_LANGUAGES = ['en', 'es', 'gl'];
const DEFAULT_LANGUAGE = 'en';

const dictionaries = Object.fromEntries(
	SUPPORTED_LANGUAGES.map((lang) => [lang, require(`../locales/${lang}.json`)])
);

function negotiateLanguage(acceptLanguage) {
	if (!acceptLanguage) return DEFAULT_LANGUAGE;

	const candidates = acceptLanguage
		.split(',')
		.map((part) => {
			const [tag, quality] = part.trim().split(';q=');
			return { code: tag.toLowerCase().split('-')[0], quality: quality ? parseFloat(quality) : 1 };
		})
		.sort((a, b) => b.quality - a.quality);

	const match = candidates.find((c) => SUPPORTED_LANGUAGES.includes(c.code));
	return match ? match.code : DEFAULT_LANGUAGE;
}

function lookup(lang, key) {
	return key.split('.').reduce((node, part) => (node && node[part] !== undefined ? node[part] : undefined), dictionaries[lang]);
}

function translate(lang, key) {
	const value = lookup(lang, key) ?? lookup(DEFAULT_LANGUAGE, key);
	return typeof value === 'string' ? value : key;
}

function i18nMiddleware(req, res, next) {
	req.lang = negotiateLanguage(req.headers['accept-language']);
	req.t = (key) => translate(req.lang, key);
	next();
}

function translateRow(t, table, row) {
	if (!row || !row.code) return row;

	const translated = { ...row };
	for (const field of ['name', 'description']) {
		if (field in row) {
			const key = `master.${table}.${row.code}.${field}`;
			const text = t(key);
			if (text !== key) translated[field] = text;
		}
	}
	return translated;
}

module.exports = { i18nMiddleware, translateRow, SUPPORTED_LANGUAGES, DEFAULT_LANGUAGE };
