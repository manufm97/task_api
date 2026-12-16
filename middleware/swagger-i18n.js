const { SUPPORTED_LANGUAGES, DEFAULT_LANGUAGE } = require('./i18n')

const specDictionaries = Object.fromEntries(
	SUPPORTED_LANGUAGES.map((lang) => [lang, require(`../locales/${lang}.json`).swagger?.spec || {}])
)

// Examples are translated only when their string values exactly match a dictionary entry
const EXAMPLE_KEYS = new Set(['example', 'examples'])

function localizeExampleNode(node, dictionary) {
	if (typeof node === 'string') return dictionary[node] || node
	if (Array.isArray(node)) return node.map((item) => localizeExampleNode(item, dictionary))
	if (!node || typeof node !== 'object') return node

	const result = {}
	for (const [key, value] of Object.entries(node)) {
		result[key] = localizeExampleNode(value, dictionary)
	}
	return result
}

function localizeNode(node, dictionary) {
	if (Array.isArray(node)) return node.map((item) => localizeNode(item, dictionary))
	if (!node || typeof node !== 'object') return node

	const result = {}
	for (const [key, value] of Object.entries(node)) {
		if (EXAMPLE_KEYS.has(key)) {
			result[key] = localizeExampleNode(value, dictionary)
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
	let dictionary = specDictionaries[language] || {}
	if (language !== 'es' && language !== 'en') {
		dictionary = { ...(specDictionaries.en || {}), ...dictionary }
	}
	return localizeNode(spec, dictionary)
}

module.exports = { localizeSpec }
