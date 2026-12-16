const express = require('express');
const router = express.Router({ mergeParams: true });
const db = require('../config/database');
const crypto = require('crypto');
const authMiddleware = require('../middleware/auth');
const { requirePermission } = require('../middleware/permissions');

router.use(authMiddleware);

const ALARM_TYPES = ['once', 'recurring'];

function mapAlarm(alarm) {
	if (!alarm) return null;
	const {
		created_at,
		updated_at,
		sent_at,
		repeat_days,
		alarm_at,
		time_of_day,
		start_date,
		end_date,
		...rest
	} = alarm;
	return {
		...rest,
		alarm_at: alarm_at || null,
		time_of_day: formatTimeOfDay(time_of_day),
		repeat_days: parseStoredRepeatDays(repeat_days),
		start_date: formatDateOnly(start_date),
		end_date: formatDateOnly(end_date),
		active: Boolean(alarm.active),
		sentAt: sent_at,
		createdAt: created_at,
		updatedAt: updated_at,
	};
}

function pickAlias(body, snakeCase, camelCase) {
	return body[snakeCase] !== undefined ? body[snakeCase] : body[camelCase];
}

function readAlarmInput(body) {
	const input = body || {};
	return {
		type: input.type,
		alarm_at: pickAlias(input, 'alarm_at', 'alarmAt'),
		time_of_day: pickAlias(input, 'time_of_day', 'timeOfDay'),
		repeat_days: pickAlias(input, 'repeat_days', 'repeatDays'),
		start_date: pickAlias(input, 'start_date', 'startDate'),
		end_date: pickAlias(input, 'end_date', 'endDate'),
		message: input.message,
		active: input.active,
	};
}

function parseAlarmAt(value) {
	if (typeof value !== 'string' && typeof value !== 'number' && !(value instanceof Date)) return null;
	const date = new Date(value);
	return Number.isNaN(date.getTime()) ? null : date;
}

function parseDateOnly(value) {
	if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
	const date = new Date(`${value}T00:00:00.000Z`);
	if (Number.isNaN(date.getTime())) return null;
	return date.toISOString().slice(0, 10) === value ? value : null;
}

function formatDateOnly(value) {
	if (!value) return null;
	if (typeof value === 'string') return value.slice(0, 10);
	const year = value.getFullYear();
	const month = String(value.getMonth() + 1).padStart(2, '0');
	const day = String(value.getDate()).padStart(2, '0');
	return `${year}-${month}-${day}`;
}

function normalizeTimeOfDay(value) {
	if (typeof value !== 'string') return null;
	const match = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/.exec(value);
	if (!match) return null;
	return `${match[1]}:${match[2]}:${match[3] || '00'}`;
}

function formatTimeOfDay(value) {
	if (!value) return null;
	return typeof value === 'string' ? value.slice(0, 5) : value;
}

function normalizeRepeatDays(value) {
	if (!Array.isArray(value) || value.length === 0) return null;
	const days = [];
	for (const item of value) {
		if (!Number.isInteger(item) || item < 1 || item > 7) return null;
		if (!days.includes(item)) days.push(item);
	}
	return days.sort((a, b) => a - b);
}

function parseStoredRepeatDays(value) {
	if (value === null || value === undefined) return null;
	if (Array.isArray(value)) return value;
	if (Buffer.isBuffer(value)) value = value.toString('utf8');
	if (typeof value === 'string') {
		try {
			const parsed = JSON.parse(value);
			return Array.isArray(parsed) ? parsed : null;
		} catch (error) {
			return null;
		}
	}
	return null;
}

function validateCommonFields(req, { message, active }) {
	const errors = [];

	if (message !== undefined && message !== null) {
		if (typeof message !== 'string') {
			errors.push(req.t('api.validation.message.invalid'));
		} else if (message.length > 255) {
			errors.push(req.t('api.validation.message.tooLong'));
		}
	}

	if (active !== undefined && typeof active !== 'boolean') {
		errors.push(req.t('api.validation.active.invalid'));
	}

	return errors;
}

function validateModeFields(req, type, fields) {
	const errors = [];
	const values = {};

	if (!ALARM_TYPES.includes(type)) {
		errors.push(req.t('api.validation.alarmType.invalid'));
		return { errors, values };
	}

	if (type === 'once') {
		const hasRecurrenceFields =
			fields.time_of_day != null ||
			fields.repeat_days != null ||
			fields.start_date != null ||
			fields.end_date != null;

		if (hasRecurrenceFields) {
			errors.push(req.t('api.validation.recurringFieldsNotAllowed'));
		}

		if (fields.alarm_at === undefined || fields.alarm_at === null || fields.alarm_at === '') {
			errors.push(req.t('api.validation.alarmAt.required'));
		} else {
			const date = parseAlarmAt(fields.alarm_at);
			if (!date) {
				errors.push(req.t('api.validation.alarmAt.invalid'));
			} else {
				values.alarm_at = date;
			}
		}
	} else {
		if (fields.alarm_at !== undefined && fields.alarm_at !== null) {
			errors.push(req.t('api.validation.alarmAtNotAllowed'));
		}

		if (fields.time_of_day === undefined || fields.time_of_day === null || fields.time_of_day === '') {
			errors.push(req.t('api.validation.timeOfDay.required'));
		} else {
			const time = normalizeTimeOfDay(fields.time_of_day);
			if (!time) {
				errors.push(req.t('api.validation.timeOfDay.invalid'));
			} else {
				values.time_of_day = time;
			}
		}

		if (fields.repeat_days === undefined || fields.repeat_days === null) {
			errors.push(req.t('api.validation.repeatDays.required'));
		} else {
			const days = normalizeRepeatDays(fields.repeat_days);
			if (!days) {
				errors.push(req.t('api.validation.repeatDays.invalid'));
			} else {
				values.repeat_days = days;
			}
		}

		let start = null;
		let end = null;

		if (fields.start_date !== undefined && fields.start_date !== null && fields.start_date !== '') {
			start = parseDateOnly(fields.start_date);
			if (!start) {
				errors.push(req.t('api.validation.startDate.invalid'));
			} else {
				values.start_date = start;
			}
		} else {
			values.start_date = null;
		}

		if (fields.end_date !== undefined && fields.end_date !== null && fields.end_date !== '') {
			end = parseDateOnly(fields.end_date);
			if (!end) {
				errors.push(req.t('api.validation.endDate.invalid'));
			} else {
				values.end_date = end;
			}
		} else {
			values.end_date = null;
		}

		if (start && end && start > end) {
			errors.push(req.t('api.validation.dateRange.invalid'));
		}
	}

	return { errors, values };
}

function resolveFullType(input) {
	if (input.type !== undefined) return input.type;
	const hasRecurrenceFields =
		input.time_of_day !== undefined ||
		input.repeat_days !== undefined ||
		input.start_date !== undefined ||
		input.end_date !== undefined;
	return hasRecurrenceFields ? 'recurring' : 'once';
}

function validateFullAlarm(req, input) {
	const type = resolveFullType(input);
	const mode = validateModeFields(req, type, input);
	const errors = [...mode.errors, ...validateCommonFields(req, input)];
	return { type, values: mode.values, errors };
}

function existingModeFields(existing) {
	if (existing.type === 'recurring') {
		return {
			alarm_at: null,
			time_of_day: formatTimeOfDay(existing.time_of_day),
			repeat_days: parseStoredRepeatDays(existing.repeat_days),
			start_date: formatDateOnly(existing.start_date),
			end_date: formatDateOnly(existing.end_date),
		};
	}
	return {
		alarm_at: existing.alarm_at,
		time_of_day: null,
		repeat_days: null,
		start_date: null,
		end_date: null,
	};
}

function validatePatchAlarm(req, existing, input) {
	const type = input.type !== undefined ? input.type : existing.type;
	const switchingType = type !== existing.type;
	const effective = {};

	if (ALARM_TYPES.includes(type)) {
		const base = switchingType ? {} : existingModeFields(existing);
		for (const field of ['alarm_at', 'time_of_day', 'repeat_days', 'start_date', 'end_date']) {
			if (switchingType) {
				effective[field] = input[field];
			} else {
				effective[field] = input[field] !== undefined ? input[field] : base[field];
			}
		}
	}

	const mode = validateModeFields(req, type, effective);
	const commonInput = {};
	if (input.message !== undefined) commonInput.message = input.message;
	if (input.active !== undefined) commonInput.active = input.active;
	const errors = [...mode.errors, ...validateCommonFields(req, commonInput)];
	return { type, values: mode.values, errors };
}

function buildModeRecord(type, values) {
	if (type === 'once') {
		return {
			type,
			alarm_at: values.alarm_at,
			time_of_day: null,
			repeat_days: null,
			start_date: null,
			end_date: null,
		};
	}
	return {
		type,
		alarm_at: null,
		time_of_day: values.time_of_day,
		repeat_days: JSON.stringify(values.repeat_days),
		start_date: values.start_date,
		end_date: values.end_date,
	};
}

async function findTask(req, res) {
	const task = await db('tasks').where({ guid: req.params.guid }).first();

	if (!task) {
		res.status(404).json({ success: false, message: req.t('api.errors.notFound.task') });
		return null;
	}

	return task;
}

/**
 * @swagger
 * components:
 *   schemas:
 *     TaskAlarm:
 *       type: object
 *       description: |
 *         Una alarma puede ser de tipo `once` (fecha/hora concreta) o `recurring`
 *         (hora del día repetida en los días seleccionados, opcionalmente dentro de un rango de fechas).
 *       properties:
 *         id:
 *           type: integer
 *         guid:
 *           type: string
 *           format: uuid
 *         task_id:
 *           type: integer
 *         type:
 *           type: string
 *           enum: [once, recurring]
 *         alarm_at:
 *           type: string
 *           format: date-time
 *           nullable: true
 *           description: Fecha y hora concreta. Obligatoria cuando `type` es `once`.
 *         time_of_day:
 *           type: string
 *           nullable: true
 *           example: "09:00"
 *           description: Hora del día en formato HH:mm. Obligatoria cuando `type` es `recurring`.
 *         repeat_days:
 *           type: array
 *           nullable: true
 *           items:
 *             type: integer
 *             minimum: 1
 *             maximum: 7
 *           example: [1, 3, 5]
 *           description: Días de la semana ISO 8601 (1=lunes, 7=domingo). Obligatorio cuando `type` es `recurring`.
 *         start_date:
 *           type: string
 *           format: date
 *           nullable: true
 *           example: "2026-12-20"
 *           description: Fecha de inicio opcional del rango de repetición.
 *         end_date:
 *           type: string
 *           format: date
 *           nullable: true
 *           example: "2027-01-31"
 *           description: Fecha de fin opcional del rango de repetición.
 *         message:
 *           type: string
 *           nullable: true
 *         active:
 *           type: boolean
 *         sentAt:
 *           type: string
 *           format: date-time
 *           nullable: true
 *         createdAt:
 *           type: string
 *           format: date-time
 *         updatedAt:
 *           type: string
 *           format: date-time
 *       required:
 *         - guid
 *         - task_id
 *         - type
 */

/**
 * @swagger
 * /api/tasks/{guid}/alarms:
 *   get:
 *     summary: Obtener las alarmas de una tarea
 *     description: Retorna una lista paginada de las alarmas asociadas a una tarea
 *     tags: [Tasks]
 *     parameters:
 *       - in: path
 *         name: guid
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: GUID de la tarea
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
 *         description: Número de alarmas por página
 *       - in: query
 *         name: active
 *         schema:
 *           type: boolean
 *         description: Filtrar por alarmas activas o inactivas
 *       - in: query
 *         name: type
 *         schema:
 *           type: string
 *           enum: [once, recurring]
 *         description: Filtrar por tipo de alarma
 *     responses:
 *       200:
 *         description: Lista de alarmas obtenida exitosamente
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
 *                     $ref: '#/components/schemas/TaskAlarm'
 *                 pagination:
 *                   type: object
 *       404:
 *         description: Tarea no encontrada
 */
router.get('/', requirePermission('tasks', 'read'), async (req, res) => {
	try {
		const task = await findTask(req, res);
		if (!task) return;

		const page = parseInt(req.query.page) || 1;
		const limit = parseInt(req.query.limit) || 10;

		let query = db('task_alarms').where('task_id', task.id);
		let countQuery = db('task_alarms').where('task_id', task.id);

		if (req.query.active !== undefined) {
			const active = req.query.active === 'true' || req.query.active === '1';
			query = query.where('active', active);
			countQuery = countQuery.where('active', active);
		}

		if (req.query.type !== undefined) {
			query = query.where('type', req.query.type);
			countQuery = countQuery.where('type', req.query.type);
		}

		const [{ count }] = await countQuery.count('* as count');
		const total = Number(count);

		const rows = await query
			.offset((page - 1) * limit)
			.limit(limit)
			.orderByRaw("CASE WHEN type = 'once' THEN alarm_at ELSE NULL END ASC")
			.orderBy('id', 'asc');

		res.status(200).json({
			success: true,
			data: rows.map(mapAlarm),
			pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
		});
	} catch (error) {
		res.status(500).json({ success: false, message: req.t('api.errors.internal'), error: error.message });
	}
});

/**
 * @swagger
 * /api/tasks/{guid}/alarms/{alarmGuid}:
 *   get:
 *     summary: Obtener una alarma de una tarea
 *     description: Retorna una alarma específica asociada a una tarea
 *     tags: [Tasks]
 *     parameters:
 *       - in: path
 *         name: guid
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: GUID de la tarea
 *       - in: path
 *         name: alarmGuid
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: GUID de la alarma
 *     responses:
 *       200:
 *         description: Alarma encontrada
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 data:
 *                   $ref: '#/components/schemas/TaskAlarm'
 *       404:
 *         description: Tarea o alarma no encontrada
 */
router.get('/:alarmGuid', requirePermission('tasks', 'read'), async (req, res) => {
	try {
		const task = await findTask(req, res);
		if (!task) return;

		const alarm = await db('task_alarms')
			.where({ guid: req.params.alarmGuid, task_id: task.id })
			.first();

		if (!alarm) {
			return res.status(404).json({ success: false, message: req.t('api.errors.notFound.alarm') });
		}

		res.status(200).json({ success: true, data: mapAlarm(alarm) });
	} catch (error) {
		res.status(500).json({ success: false, message: req.t('api.errors.internal'), error: error.message });
	}
});

/**
 * @swagger
 * /api/tasks/{guid}/alarms:
 *   post:
 *     summary: Crear una alarma para una tarea
 *     description: |
 *       Crea una nueva alarma asociada a una tarea. Si se omite `type`, se deduce
 *       `recurring` cuando se envían campos de repetición y `once` en caso contrario.
 *     tags: [Tasks]
 *     parameters:
 *       - in: path
 *         name: guid
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: GUID de la tarea
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               type:
 *                 type: string
 *                 enum: [once, recurring]
 *                 default: once
 *               alarm_at:
 *                 type: string
 *                 format: date-time
 *                 description: Fecha y hora concreta (obligatoria para `once`)
 *               time_of_day:
 *                 type: string
 *                 description: Hora del día HH:mm (obligatoria para `recurring`)
 *               repeat_days:
 *                 type: array
 *                 items:
 *                   type: integer
 *                   minimum: 1
 *                   maximum: 7
 *                 description: Días ISO 8601, 1=lunes ... 7=domingo (obligatorio para `recurring`)
 *               start_date:
 *                 type: string
 *                 format: date
 *                 description: Fecha de inicio opcional del rango (solo `recurring`)
 *               end_date:
 *                 type: string
 *                 format: date
 *                 description: Fecha de fin opcional del rango (solo `recurring`)
 *               message:
 *                 type: string
 *                 maxLength: 255
 *               active:
 *                 type: boolean
 *                 default: true
 *           examples:
 *             fechaConcreta:
 *               summary: Alarma en fecha concreta
 *               value:
 *                 type: once
 *                 alarm_at: "2026-12-20T09:00:00.000Z"
 *                 message: "Revisar la tarea"
 *             rangoRecurrente:
 *               summary: Alarma recurrente por rango de fechas
 *               value:
 *                 type: recurring
 *                 time_of_day: "09:00"
 *                 repeat_days: [1, 3, 5]
 *                 start_date: "2026-12-20"
 *                 end_date: "2027-01-31"
 *                 message: "Revisar la tarea"
 *     responses:
 *       201:
 *         description: Alarma creada exitosamente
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
 *                   $ref: '#/components/schemas/TaskAlarm'
 *       400:
 *         description: Datos inválidos
 *       404:
 *         description: Tarea no encontrada
 */
router.post('/', requirePermission('tasks', 'create'), async (req, res) => {
	try {
		const task = await findTask(req, res);
		if (!task) return;

		const input = readAlarmInput(req.body);
		const { type, values, errors } = validateFullAlarm(req, input);

		if (errors.length > 0) {
			return res.status(400).json({ success: false, message: req.t('api.errors.invalidData'), errors });
		}

		const guid = crypto.randomUUID();
		const record = buildModeRecord(type, values);

		await db('task_alarms').insert({
			guid,
			task_id: task.id,
			...record,
			message: input.message ? input.message.trim() : null,
			active: input.active !== undefined ? input.active : true,
			created_at: db.fn.now(),
			updated_at: db.fn.now(),
		});

		const alarm = await db('task_alarms').where({ guid }).first();

		res.status(201).json({
			success: true,
			message: req.t('api.messages.alarmCreated'),
			data: mapAlarm(alarm),
		});
	} catch (error) {
		res.status(500).json({ success: false, message: req.t('api.errors.internal'), error: error.message });
	}
});

/**
 * @swagger
 * /api/tasks/{guid}/alarms/{alarmGuid}:
 *   put:
 *     summary: Actualizar una alarma completa
 *     description: Reemplaza todos los campos de una alarma existente
 *     tags: [Tasks]
 *     parameters:
 *       - in: path
 *         name: guid
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: GUID de la tarea
 *       - in: path
 *         name: alarmGuid
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: GUID de la alarma
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               type:
 *                 type: string
 *                 enum: [once, recurring]
 *                 default: once
 *               alarm_at:
 *                 type: string
 *                 format: date-time
 *               time_of_day:
 *                 type: string
 *               repeat_days:
 *                 type: array
 *                 items:
 *                   type: integer
 *                   minimum: 1
 *                   maximum: 7
 *               start_date:
 *                 type: string
 *                 format: date
 *               end_date:
 *                 type: string
 *                 format: date
 *               message:
 *                 type: string
 *                 maxLength: 255
 *               active:
 *                 type: boolean
 *     responses:
 *       200:
 *         description: Alarma actualizada exitosamente
 *       400:
 *         description: Datos inválidos
 *       404:
 *         description: Tarea o alarma no encontrada
 */
router.put('/:alarmGuid', requirePermission('tasks', 'update'), async (req, res) => {
	try {
		const task = await findTask(req, res);
		if (!task) return;

		const existing = await db('task_alarms')
			.where({ guid: req.params.alarmGuid, task_id: task.id })
			.first();

		if (!existing) {
			return res.status(404).json({ success: false, message: req.t('api.errors.notFound.alarm') });
		}

		const input = readAlarmInput(req.body);
		const { type, values, errors } = validateFullAlarm(req, input);

		if (errors.length > 0) {
			return res.status(400).json({ success: false, message: req.t('api.errors.invalidData'), errors });
		}

		const record = buildModeRecord(type, values);

		await db('task_alarms').where({ id: existing.id }).update({
			...record,
			message: input.message ? input.message.trim() : null,
			active: input.active !== undefined ? input.active : true,
			updated_at: db.fn.now(),
		});

		const alarm = await db('task_alarms').where({ id: existing.id }).first();

		res.status(200).json({ success: true, message: req.t('api.messages.alarmUpdated'), data: mapAlarm(alarm) });
	} catch (error) {
		res.status(500).json({ success: false, message: req.t('api.errors.internal'), error: error.message });
	}
});

/**
 * @swagger
 * /api/tasks/{guid}/alarms/{alarmGuid}:
 *   patch:
 *     summary: Actualizar parcialmente una alarma
 *     description: Actualiza solo los campos especificados de una alarma
 *     tags: [Tasks]
 *     parameters:
 *       - in: path
 *         name: guid
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: GUID de la tarea
 *       - in: path
 *         name: alarmGuid
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: GUID de la alarma
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               type:
 *                 type: string
 *                 enum: [once, recurring]
 *               alarm_at:
 *                 type: string
 *                 format: date-time
 *               time_of_day:
 *                 type: string
 *               repeat_days:
 *                 type: array
 *                 items:
 *                   type: integer
 *                   minimum: 1
 *                   maximum: 7
 *               start_date:
 *                 type: string
 *                 format: date
 *                 nullable: true
 *               end_date:
 *                 type: string
 *                 format: date
 *                 nullable: true
 *               message:
 *                 type: string
 *                 maxLength: 255
 *                 nullable: true
 *               active:
 *                 type: boolean
 *     responses:
 *       200:
 *         description: Alarma actualizada exitosamente
 *       400:
 *         description: Datos inválidos
 *       404:
 *         description: Tarea o alarma no encontrada
 */
router.patch('/:alarmGuid', requirePermission('tasks', 'update'), async (req, res) => {
	try {
		const task = await findTask(req, res);
		if (!task) return;

		const existing = await db('task_alarms')
			.where({ guid: req.params.alarmGuid, task_id: task.id })
			.first();

		if (!existing) {
			return res.status(404).json({ success: false, message: req.t('api.errors.notFound.alarm') });
		}

		const input = readAlarmInput(req.body);
		const { type, values, errors } = validatePatchAlarm(req, existing, input);

		if (errors.length > 0) {
			return res.status(400).json({ success: false, message: req.t('api.errors.invalidData'), errors });
		}

		const updateData = {
			...buildModeRecord(type, values),
			updated_at: db.fn.now(),
		};

		if (input.message !== undefined) updateData.message = input.message ? input.message.trim() : null;
		if (input.active !== undefined) updateData.active = input.active;

		await db('task_alarms').where({ id: existing.id }).update(updateData);

		const alarm = await db('task_alarms').where({ id: existing.id }).first();

		res.status(200).json({ success: true, message: req.t('api.messages.alarmUpdated'), data: mapAlarm(alarm) });
	} catch (error) {
		res.status(500).json({ success: false, message: req.t('api.errors.internal'), error: error.message });
	}
});

/**
 * @swagger
 * /api/tasks/{guid}/alarms/{alarmGuid}:
 *   delete:
 *     summary: Eliminar una alarma
 *     description: Elimina una alarma específica asociada a una tarea
 *     tags: [Tasks]
 *     parameters:
 *       - in: path
 *         name: guid
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: GUID de la tarea
 *       - in: path
 *         name: alarmGuid
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: GUID de la alarma a eliminar
 *     responses:
 *       200:
 *         description: Alarma eliminada exitosamente
 *       404:
 *         description: Tarea o alarma no encontrada
 */
router.delete('/:alarmGuid', requirePermission('tasks', 'delete'), async (req, res) => {
	try {
		const task = await findTask(req, res);
		if (!task) return;

		const alarm = await db('task_alarms')
			.where({ guid: req.params.alarmGuid, task_id: task.id })
			.first();

		if (!alarm) {
			return res.status(404).json({ success: false, message: req.t('api.errors.notFound.alarm') });
		}

		await db('task_alarms').where({ id: alarm.id }).del();

		res.status(200).json({ success: true, message: req.t('api.messages.alarmDeleted'), data: mapAlarm(alarm) });
	} catch (error) {
		res.status(500).json({ success: false, message: req.t('api.errors.internal'), error: error.message });
	}
});

module.exports = router;
