const jwt = require('jsonwebtoken');
const db = require('../config/database');

async function hasPermission(guid, resource, action) {
	const user = await db('users').where({ guid }).first();

	if (!user || !user.active) return false;

	const granted = await db('user_profiles')
		.join('profile_permissions', 'user_profiles.profile_id', 'profile_permissions.profile_id')
		.join('permissions', 'profile_permissions.permission_id', 'permissions.id')
		.where('user_profiles.user_id', user.id)
		.where('permissions.resource', resource)
		.whereIn('permissions.action', [action, 'manage'])
		.first('permissions.id');

	return Boolean(granted);
}

async function callerHasPermission(req, resource, action) {
	const authHeader = req.headers.authorization;

	if (!authHeader || !authHeader.startsWith('Bearer ')) return false;

	let decoded;
	try {
		decoded = jwt.verify(authHeader.split(' ')[1], process.env.JWT_SECRET);
	} catch (error) {
		return false;
	}

	return hasPermission(decoded.guid, resource, action);
}

function requirePermission(resource, action) {
	return async (req, res, next) => {
		try {
			if (!(await hasPermission(req.user.guid, resource, action))) {
				return res.status(403).json({ success: false, message: req.t('api.errors.noPermission') });
			}
			next();
		} catch (error) {
			res.status(500).json({ success: false, message: req.t('api.errors.internal'), error: error.message });
		}
	};
}

module.exports = { requirePermission, hasPermission, callerHasPermission };
