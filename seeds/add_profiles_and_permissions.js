const crypto = require('crypto');

exports.seed = async function (knex) {
	// ── Permissions ──────────────────────────────────────────
	const permissions = [
		{ code: 'tasks_create', name: 'Create tasks', description: 'Allows creating new tasks', resource: 'tasks', action: 'create' },
		{ code: 'tasks_read', name: 'View tasks', description: 'Allows listing and viewing tasks', resource: 'tasks', action: 'read' },
		{ code: 'tasks_update', name: 'Update tasks', description: 'Allows modifying existing tasks', resource: 'tasks', action: 'update' },
		{ code: 'tasks_delete', name: 'Delete tasks', description: 'Allows deleting tasks', resource: 'tasks', action: 'delete' },
		{ code: 'users_create', name: 'Create users', description: 'Allows creating new users', resource: 'users', action: 'create' },
		{ code: 'users_read', name: 'View users', description: 'Allows listing and viewing users', resource: 'users', action: 'read' },
		{ code: 'users_update', name: 'Update users', description: 'Allows modifying existing users', resource: 'users', action: 'update' },
		{ code: 'users_delete', name: 'Delete users', description: 'Allows deleting users', resource: 'users', action: 'delete' },
		{ code: 'profiles_manage', name: 'Manage profiles', description: 'Allows managing user profiles', resource: 'profiles', action: 'manage' },
		{ code: 'permissions_manage', name: 'Manage permissions', description: 'Allows managing system permissions', resource: 'permissions', action: 'manage' },
	];

	for (const permission of permissions) {
		await knex('permissions')
			.where({ resource: permission.resource, action: permission.action })
			.whereNull('code')
			.update({ code: permission.code });
	}

	const existingPermissionCodes = (await knex('permissions').select('code')).map(row => row.code);
	const missingPermissions = permissions
		.filter(p => !existingPermissionCodes.includes(p.code))
		.map(p => ({ guid: crypto.randomUUID(), ...p }));

	if (missingPermissions.length > 0) {
		await knex('permissions').insert(missingPermissions);
	}

	// ── Profiles ─────────────────────────────────────────────
	const profileData = [
		{ code: 'admin', name: 'Admin', description: 'System administrator with full access' },
		{ code: 'user', name: 'User', description: 'Standard system user' },
		{ code: 'viewer', name: 'Viewer', description: 'Read-only user' },
	];

	for (const profile of profileData) {
		await knex('profiles').where({ name: profile.name }).whereNull('code').update({ code: profile.code });
	}

	const existingProfileCodes = (await knex('profiles').select('code')).map(row => row.code);
	const missingProfiles = profileData
		.filter(p => !existingProfileCodes.includes(p.code))
		.map(p => ({ guid: crypto.randomUUID(), ...p }));

	if (missingProfiles.length > 0) {
		await knex('profiles').insert(missingProfiles);
	}

	// ── Profile-Permissions ──────────────────────────────────
	const profiles = await knex('profiles').select('id', 'code');
	const allPerms = await knex('permissions').select('id', 'code');

	const defaultGrants = {
		admin: allPerms,
		user: allPerms.filter(p => p.code.startsWith('tasks_') || p.code === 'users_read'),
		viewer: allPerms.filter(p => p.code === 'tasks_read'),
	};

	const existingLinks = await knex('profile_permissions').select('profile_id', 'permission_id');
	const links = [];

	for (const profile of profiles) {
		for (const perm of defaultGrants[profile.code] || []) {
			const exists = existingLinks.some(l => l.profile_id === profile.id && l.permission_id === perm.id);
			if (!exists) {
				links.push({ profile_id: profile.id, permission_id: perm.id, created_at: knex.fn.now() });
			}
		}
	}

	if (links.length > 0) {
		await knex('profile_permissions').insert(links);
	}
};
