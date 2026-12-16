const express = require('express');
const router = express.Router();
const db = require('../config/database');
const crypto = require('crypto');
const argon2 = require('argon2');
const jwt = require('jsonwebtoken');
const authMiddleware = require('../middleware/auth');
const { requirePermission, callerHasPermission } = require('../middleware/permissions');
const { translateRow } = require('../middleware/i18n');

router.use((req, res, next) => {
	if ((req.path === '/login' || req.path === '/') && req.method === 'POST') {
		return next();
	}
	authMiddleware(req, res, next);
});

function mapUser(user) {
	if (!user) return null;
	const { password, created_at, updated_at, ...rest } = user;
	return { ...rest, createdAt: created_at, updatedAt: updated_at };
}

/**
 * @swagger
 * components:
 *   schemas:
 *     User:
 *       type: object
 *       properties:
 *         id:
 *           type: string
 *           format: uuid
 *           description: GUID del usuario
 *         user_name:
 *           type: string
 *           description: Nombre de usuario
 *         first_name:
 *           type: string
 *           description: Primer nombre
 *         last_name_1:
 *           type: string
 *           description: Primer apellido
 *         last_name_2:
 *           type: string
 *           description: Segundo apellido
 *         email:
 *           type: string
 *           format: email
 *           description: Correo electrónico
 *         password:
 *           type: string
 *           description: Contraseña
 *         active:
 *           type: boolean
 *           description: Estado activo
 *         createdAt:
 *           type: string
 *           format: date-time
 *         updatedAt:
 *           type: string
 *           format: date-time
 *       required:
 *         - id
 *         - user_name
 *         - first_name
 *         - last_name_1
 *         - email
 *         - password
 */

/**
 * @swagger
 * /api/users:
 *   get:
 *     summary: Obtener todos los usuarios
 *     description: Retorna una lista de todos los usuarios con paginación opcional
 *     tags: [Users]
 *     parameters:
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *           minimum: 1
 *           default: 1
 *         description: Número de página
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           minimum: 1
 *           maximum: 100
 *           default: 10
 *         description: Número de usuarios por página
 *       - in: query
 *         name: active
 *         schema:
 *           type: boolean
 *         description: Filtrar por estado activo
 *     responses:
 *       200:
 *         description: Lista de usuarios obtenida exitosamente
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 data:
 *                   type: array
 *                   items:
 *                     $ref: '#/components/schemas/User'
 *                 pagination:
 *                   type: object
 *                   properties:
 *                     page:
 *                       type: integer
 *                     limit:
 *                       type: integer
 *                     total:
 *                       type: integer
 *                     totalPages:
 *                       type: integer
 */
router.get('/', requirePermission('users', 'read'), async (req, res) => {
	try {
		const page = parseInt(req.query.page) || 1;
		const limit = parseInt(req.query.limit) || 10;
		const active = req.query.active;

		let query = db('users');
		let countQuery = db('users');

		if (active !== undefined) {
			const isActive = active === 'true';
			query = query.where('active', isActive);
			countQuery = countQuery.where('active', isActive);
		}

		const [{ count }] = await countQuery.count('* as count');
		const total = Number(count);

		const rows = await query
			.offset((page - 1) * limit)
			.limit(limit)
			.orderBy('created_at', 'desc');

		const data = rows.map(mapUser);

		res.status(200).json({
			success: true,
			data,
			pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
		});
	} catch (error) {
		res.status(500).json({ success: false, message: req.t('api.errors.internal'), error: error.message });
	}
});

/**
 * @swagger
 * /api/users/{guid}:
 *   get:
 *     summary: Obtener un usuario por GUID
 *     description: Retorna un usuario específico por su GUID
 *     tags: [Users]
 *     parameters:
 *       - in: path
 *         name: guid
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: GUID del usuario
 *     responses:
 *       200:
 *         description: Usuario encontrado
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 data:
 *                   $ref: '#/components/schemas/User'
 *       404:
 *         description: Usuario no encontrado
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 message:
 *                   type: string
 */
router.get('/:guid', requirePermission('users', 'read'), async (req, res) => {
	try {
		const { guid } = req.params;

		const user = await db('users').where({ guid }).first();

		if (!user) {
			return res.status(404).json({ success: false, message: req.t('api.errors.notFound.user') });
		}

		res.status(200).json({ success: true, data: mapUser(user) });
	} catch (error) {
		res.status(500).json({ success: false, message: req.t('api.errors.internal'), error: error.message });
	}
});

/**
 * @swagger
 * /api/users/login:
 *   post:
 *     summary: Iniciar sesión
 *     description: Autentica un usuario con email y contraseña
 *     tags: [Users]
 *     security: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - email
 *               - password
 *             properties:
 *               email:
 *                 type: string
 *                 format: email
 *                 description: Correo electrónico
 *               password:
 *                 type: string
 *                 minLength: 6
 *                 description: Contraseña
 *     responses:
 *       200:
 *         description: Login exitoso
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 message:
 *                   type: string
 *                 data:
 *                   $ref: '#/components/schemas/User'
 *       401:
 *         description: Credenciales inválidas
 *       400:
 *         description: Datos inválidos
 */
router.post('/login', async (req, res) => {
	try {
		const { email, password } = req.body;

		const errors = [];

		if (!email || email.trim() === '') {
			errors.push(req.t('api.validation.email.required'));
		} else if (!/\S+@\S+\.\S+/.test(email)) {
			errors.push(req.t('api.validation.email.invalid'));
		}

		if (!password || password.trim() === '') {
			errors.push(req.t('api.validation.password.required'));
		}

		if (errors.length > 0) {
			return res.status(400).json({ success: false, message: req.t('api.errors.invalidData'), errors });
		}

		const user = await db('users').where({ email: email.trim().toLowerCase() }).first();

		if (!user) {
			return res.status(401).json({ success: false, message: req.t('api.errors.invalidCredentials') });
		}

		const validPassword = await argon2.verify(user.password, password);

		if (!validPassword) {
			return res.status(401).json({ success: false, message: req.t('api.errors.invalidCredentials') });
		}

		if (!user.active) {
			return res.status(403).json({ success: false, message: req.t('api.errors.inactiveUser') });
		}

		const token = jwt.sign(
			{ guid: user.guid, email: user.email },
			process.env.JWT_SECRET,
			{ expiresIn: '1h' }
		);

		res.status(200).json({ success: true, message: req.t('api.messages.loginSuccess'), sessionToken: token, data: mapUser(user) });
	} catch (error) {
		res.status(500).json({ success: false, message: req.t('api.errors.internal'), error: error.message });
	}
});

/**
 * @swagger
 * /api/users:
 *   post:
 *     summary: Crear un nuevo usuario
 *     description: Crea un nuevo usuario en el sistema
 *     tags: [Users]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - user_name
 *               - first_name
 *               - last_name_1
 *               - email
 *               - password
 *             properties:
 *               user_name:
 *                 type: string
 *                 minLength: 1
 *                 maxLength: 50
 *                 description: Nombre de usuario
 *               first_name:
 *                 type: string
 *                 minLength: 1
 *                 maxLength: 100
 *                 description: Primer nombre
 *               last_name_1:
 *                 type: string
 *                 minLength: 1
 *                 maxLength: 100
 *                 description: Primer apellido
 *               last_name_2:
 *                 type: string
 *                 maxLength: 100
 *                 description: Segundo apellido
 *               email:
 *                 type: string
 *                 format: email
 *                 description: Correo electrónico
 *               password:
 *                 type: string
 *                 minLength: 6
 *                 description: Contraseña
 *               active:
 *                 type: boolean
 *                 default: false
 *                 description: Estado activo
 *               profileGuid:
 *                 type: string
 *                 format: uuid
 *                 description: GUID del perfil a asignar al usuario
 *             example:
 *               user_name: "john_doe"
 *               first_name: "John"
 *               last_name_1: "Doe"
 *               last_name_2: "Smith"
 *               email: "john.doe@example.com"
 *               password: "password123"
 *               active: true
 *               profileGuid: "uuid-del-perfil"
 *     responses:
 *       201:
 *         description: Usuario creado exitosamente
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 message:
 *                   type: string
 *                 data:
 *                   $ref: '#/components/schemas/User'
 *       400:
 *         description: Datos inválidos
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 message:
 *                   type: string
 *                 errors:
 *                   type: array
 *                   items:
 *                     type: string
 */
router.post('/', async (req, res) => {
	try {
		const { user_name, first_name, last_name_1, last_name_2, email, password, active, profileGuid } = req.body;

		const canAssign = await callerHasPermission(req, 'users', 'create');

		if (!canAssign && (active || profileGuid)) {
			return res.status(403).json({ success: false, message: req.t('api.errors.adminOnlyAssign') });
		}

		const errors = [];

		if (!user_name || user_name.trim() === '') {
			errors.push(req.t('api.validation.userName.required'));
		} else if (user_name.length > 50) {
			errors.push(req.t('api.validation.userName.tooLong'));
		}

		if (!first_name || first_name.trim() === '') {
			errors.push(req.t('api.validation.firstName.required'));
		} else if (first_name.length > 100) {
			errors.push(req.t('api.validation.firstName.tooLong'));
		}

		if (!last_name_1 || last_name_1.trim() === '') {
			errors.push(req.t('api.validation.lastName1.required'));
		} else if (last_name_1.length > 100) {
			errors.push(req.t('api.validation.lastName1.tooLong'));
		}

		if (last_name_2 && last_name_2.length > 100) {
			errors.push(req.t('api.validation.lastName2.tooLong'));
		}

		if (!email || email.trim() === '') {
			errors.push(req.t('api.validation.email.required'));
		} else if (!/\S+@\S+\.\S+/.test(email)) {
			errors.push(req.t('api.validation.email.invalid'));
		}

		if (!password || password.length < 6) {
			errors.push(req.t('api.validation.password.minLength'));
		}

		let profile = null;

		if (profileGuid) {
			profile = await db('profiles').where({ guid: profileGuid }).first();
			if (!profile) {
				errors.push(req.t('api.validation.profileNotFound'));
			}
		}

		if (errors.length > 0) {
			return res.status(400).json({ success: false, message: req.t('api.errors.invalidData'), errors });
		}

		const passwordHash = await argon2.hash(password);
		const guid = crypto.randomUUID();

		await db('users').insert({
			guid,
			user_name: user_name.trim(),
			first_name: first_name.trim(),
			last_name_1: last_name_1.trim(),
			last_name_2: last_name_2 ? last_name_2.trim() : null,
			email: email.trim().toLowerCase(),
			password: passwordHash,
			active: active || false,
			created_at: db.fn.now(),
			updated_at: db.fn.now(),
		});

		const user = await db('users').where({ guid }).first();

		if (profile) {
			await db('user_profiles').insert({
				user_id: user.id,
				profile_id: profile.id,
				created_at: db.fn.now(),
				updated_at: db.fn.now(),
			});
		}

		const userData = mapUser(user);
		if (profile) {
			const localized = translateRow(req.t, 'profiles', { code: profile.code, name: profile.name, description: profile.description });
			userData.profile = { guid: profile.guid, name: localized.name, description: localized.description };
		}

		res.status(201).json({
			success: true,
			message: req.t('api.messages.userCreated'),
			data: userData,
		});
	} catch (error) {
		if (error.code === 'ER_DUP_ENTRY') {
			return res.status(409).json({ success: false, message: req.t('api.errors.duplicateUser') });
		}
		res.status(500).json({ success: false, message: req.t('api.errors.internal'), error: error.message });
	}
});

/**
 * @swagger
 * /api/users/{guid}:
 *   put:
 *     summary: Actualizar un usuario completo
 *     description: Actualiza todos los campos de un usuario existente
 *     tags: [Users]
 *     parameters:
 *       - in: path
 *         name: guid
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: GUID del usuario
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - user_name
 *               - first_name
 *               - last_name_1
 *               - email
 *               - password
 *             properties:
 *               user_name:
 *                 type: string
 *                 minLength: 1
 *                 maxLength: 50
 *               first_name:
 *                 type: string
 *                 minLength: 1
 *                 maxLength: 100
 *               last_name_1:
 *                 type: string
 *                 minLength: 1
 *                 maxLength: 100
 *               last_name_2:
 *                 type: string
 *                 maxLength: 100
 *               email:
 *                 type: string
 *                 format: email
 *               password:
 *                 type: string
 *                 minLength: 6
 *               active:
 *                 type: boolean
 *     responses:
 *       200:
 *         description: Usuario actualizado exitosamente
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 message:
 *                   type: string
 *                 data:
 *                   $ref: '#/components/schemas/User'
 *       404:
 *         description: Usuario no encontrado
 *       400:
 *         description: Datos inválidos
 */
router.put('/:guid', requirePermission('users', 'update'), async (req, res) => {
	try {
		const { guid } = req.params;
		const { user_name, first_name, last_name_1, last_name_2, email, password, active } = req.body;

		const existing = await db('users').where({ guid }).first();

		if (!existing) {
			return res.status(404).json({ success: false, message: req.t('api.errors.notFound.user') });
		}

		const errors = [];

		if (!user_name || user_name.trim() === '') {
			errors.push(req.t('api.validation.userName.required'));
		} else if (user_name.length > 50) {
			errors.push(req.t('api.validation.userName.tooLong'));
		}

		if (!first_name || first_name.trim() === '') {
			errors.push(req.t('api.validation.firstName.required'));
		} else if (first_name.length > 100) {
			errors.push(req.t('api.validation.firstName.tooLong'));
		}

		if (!last_name_1 || last_name_1.trim() === '') {
			errors.push(req.t('api.validation.lastName1.required'));
		} else if (last_name_1.length > 100) {
			errors.push(req.t('api.validation.lastName1.tooLong'));
		}

		if (last_name_2 && last_name_2.length > 100) {
			errors.push(req.t('api.validation.lastName2.tooLong'));
		}

		if (!email || email.trim() === '') {
			errors.push(req.t('api.validation.email.required'));
		} else if (!/\S+@\S+\.\S+/.test(email)) {
			errors.push(req.t('api.validation.email.invalid'));
		}

		if (password && password.length < 6) {
			errors.push(req.t('api.validation.password.minLength'));
		}

		if (errors.length > 0) {
			return res.status(400).json({ success: false, message: req.t('api.errors.invalidData'), errors });
		}

		const updateData = {
			user_name: user_name.trim(),
			first_name: first_name.trim(),
			last_name_1: last_name_1.trim(),
			last_name_2: last_name_2 ? last_name_2.trim() : null,
			email: email.trim().toLowerCase(),
			active: active !== undefined ? active : existing.active,
			updated_at: db.fn.now(),
		};

		if (password) {
			updateData.password = await argon2.hash(password);
		}

		await db('users').where({ guid }).update(updateData);

		const user = await db('users').where({ guid }).first();

		res.status(200).json({ success: true, message: req.t('api.messages.userUpdated'), data: mapUser(user) });
	} catch (error) {
		if (error.code === 'ER_DUP_ENTRY') {
			return res.status(409).json({ success: false, message: req.t('api.errors.duplicateUser') });
		}
		res.status(500).json({ success: false, message: req.t('api.errors.internal'), error: error.message });
	}
});

/**
 * @swagger
 * /api/users/{guid}:
 *   patch:
 *     summary: Actualizar parcialmente un usuario
 *     description: Actualiza solo los campos especificados de un usuario
 *     tags: [Users]
 *     parameters:
 *       - in: path
 *         name: guid
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: GUID del usuario
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               user_name:
 *                 type: string
 *                 minLength: 1
 *                 maxLength: 50
 *               first_name:
 *                 type: string
 *                 minLength: 1
 *                 maxLength: 100
 *               last_name_1:
 *                 type: string
 *                 minLength: 1
 *                 maxLength: 100
 *               last_name_2:
 *                 type: string
 *                 maxLength: 100
 *               email:
 *                 type: string
 *                 format: email
 *               password:
 *                 type: string
 *                 minLength: 6
 *               active:
 *                 type: boolean
 *     responses:
 *       200:
 *         description: Usuario actualizado exitosamente
 *       404:
 *         description: Usuario no encontrado
 *       400:
 *         description: Datos inválidos
 */
router.patch('/:guid', requirePermission('users', 'update'), async (req, res) => {
	try {
		const { guid } = req.params;
		const { user_name, first_name, last_name_1, last_name_2, email, password, active } = req.body;

		const existing = await db('users').where({ guid }).first();

		if (!existing) {
			return res.status(404).json({ success: false, message: req.t('api.errors.notFound.user') });
		}

		const errors = [];

		if (user_name !== undefined) {
			if (!user_name || user_name.trim() === '') {
				errors.push(req.t('api.validation.userName.empty'));
			} else if (user_name.length > 50) {
				errors.push(req.t('api.validation.userName.tooLong'));
			}
		}

		if (first_name !== undefined) {
			if (!first_name || first_name.trim() === '') {
				errors.push(req.t('api.validation.firstName.empty'));
			} else if (first_name.length > 100) {
				errors.push(req.t('api.validation.firstName.tooLong'));
			}
		}

		if (last_name_1 !== undefined) {
			if (!last_name_1 || last_name_1.trim() === '') {
				errors.push(req.t('api.validation.lastName1.empty'));
			} else if (last_name_1.length > 100) {
				errors.push(req.t('api.validation.lastName1.tooLong'));
			}
		}

		if (last_name_2 && last_name_2.length > 100) {
			errors.push(req.t('api.validation.lastName2.tooLong'));
		}

		if (email !== undefined) {
			if (!email || email.trim() === '') {
				errors.push(req.t('api.validation.email.empty'));
			} else if (!/\S+@\S+\.\S+/.test(email)) {
				errors.push(req.t('api.validation.email.invalid'));
			}
		}

		if (password !== undefined && password.length < 6) {
			errors.push(req.t('api.validation.password.minLength'));
		}

		if (errors.length > 0) {
			return res.status(400).json({ success: false, message: req.t('api.errors.invalidData'), errors });
		}

		const updateData = { updated_at: db.fn.now() };

		if (user_name !== undefined) updateData.user_name = user_name.trim();
		if (first_name !== undefined) updateData.first_name = first_name.trim();
		if (last_name_1 !== undefined) updateData.last_name_1 = last_name_1.trim();
		if (last_name_2 !== undefined) updateData.last_name_2 = last_name_2 ? last_name_2.trim() : null;
		if (email !== undefined) updateData.email = email.trim().toLowerCase();
		if (password !== undefined) updateData.password = await argon2.hash(password);
		if (active !== undefined) updateData.active = active;

		await db('users').where({ guid }).update(updateData);

		const user = await db('users').where({ guid }).first();

		res.status(200).json({ success: true, message: req.t('api.messages.userUpdated'), data: mapUser(user) });
	} catch (error) {
		if (error.code === 'ER_DUP_ENTRY') {
			return res.status(409).json({ success: false, message: req.t('api.errors.duplicateUser') });
		}
		res.status(500).json({ success: false, message: req.t('api.errors.internal'), error: error.message });
	}
});

/**
 * @swagger
 * /api/users/{guid}:
 *   delete:
 *     summary: Eliminar un usuario
 *     description: Elimina un usuario específico del sistema
 *     tags: [Users]
 *     parameters:
 *       - in: path
 *         name: guid
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: GUID del usuario a eliminar
 *     responses:
 *       200:
 *         description: Usuario eliminado exitosamente
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 message:
 *                   type: string
 *       404:
 *         description: Usuario no encontrado
 *       400:
 *         description: GUID inválido
 */
router.delete('/:guid', requirePermission('users', 'delete'), async (req, res) => {
	try {
		const { guid } = req.params;

		const user = await db('users').where({ guid }).first();

		if (!user) {
			return res.status(404).json({ success: false, message: req.t('api.errors.notFound.user') });
		}

		await db('users').where({ guid }).del();

		res.status(200).json({ success: true, message: req.t('api.messages.userDeleted'), data: mapUser(user) });
	} catch (error) {
		res.status(500).json({ success: false, message: req.t('api.errors.internal'), error: error.message });
	}
});

/**
 * @swagger
 * /api/users/{guid}/profile:
 *   patch:
 *     summary: Asignar perfil a un usuario
 *     description: Asigna un perfil a un usuario específico
 *     tags: [Users]
 *     parameters:
 *       - in: path
 *         name: guid
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: GUID del usuario
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - profileGuid
 *             properties:
 *               profileGuid:
 *                 type: string
 *                 format: uuid
 *                 description: GUID del perfil a asignar
 *     responses:
 *       200:
 *         description: Perfil asignado exitosamente
 *       404:
 *         description: Usuario o perfil no encontrado
 *       400:
 *         description: Datos inválidos
 */
router.patch('/:guid/profile', requirePermission('users', 'update'), async (req, res) => {
	try {
		const { guid } = req.params;
		const { profileGuid } = req.body;

		if (!profileGuid) {
			return res.status(400).json({ success: false, message: req.t('api.validation.profileGuidRequired') });
		}

		const user = await db('users').where({ guid }).first();

		if (!user) {
			return res.status(404).json({ success: false, message: req.t('api.errors.notFound.user') });
		}

		const profile = await db('profiles').where({ guid: profileGuid }).first();

		if (!profile) {
			return res.status(404).json({ success: false, message: req.t('api.errors.notFound.profile') });
		}

		const existing = await db('user_profiles').where({ user_id: user.id }).first();

		if (existing) {
			await db('user_profiles').where({ user_id: user.id }).update({ profile_id: profile.id, updated_at: db.fn.now() });
		} else {
			await db('user_profiles').insert({
				user_id: user.id,
				profile_id: profile.id,
				created_at: db.fn.now(),
				updated_at: db.fn.now(),
			});
		}

		res.status(200).json({ success: true, message: req.t('api.messages.profileAssigned') });
	} catch (error) {
		res.status(500).json({ success: false, message: req.t('api.errors.internal'), error: error.message });
	}
});

module.exports = router;
