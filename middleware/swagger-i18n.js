const { SUPPORTED_LANGUAGES, DEFAULT_LANGUAGE } = require('./i18n')

const specDictionaries = Object.fromEntries(
	SUPPORTED_LANGUAGES.map((lang) => [lang, require(`../locales/${lang}.json`).swagger?.spec || {}])
)

// Examples and schemas may contain the same words as the documentation, never translate them
const SKIPPED_KEYS = new Set(['example', 'examples'])

function localizeNode(node, dictionary) {
	if (Array.isArray(node)) return node.map((item) => localizeNode(item, dictionary))
	if (!node || typeof node !== 'object') return node

	const result = {}
	for (const [key, value] of Object.entries(node)) {
		if (SKIPPED_KEYS.has(key)) {
			result[key] = value
		} else if ((key === 'summary' || key === 'description') && typeof value === 'string') {
			result[key] = dictionary[value] || value
		} else {
			result[key] = localizeNode(value, dictionary)
		}
	}
	return result
}

function localizeSpec(spec, lang) {
	const language = SUPPORTED_LANGUAGES.includes(lang) ? lang : DEFAULT_LANGUAGE
	return localizeNode(spec, specDictionaries[language])
}

module.exports = { localizeSpec }
