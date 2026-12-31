import { Permissions } from '@rocket.chat/models';

import { permissions } from '../lib/authorization/constant/permissions';

/** Permissions this fork adds on top of upstream; created on every boot because upstream only upserts on a version change. */
const FORK_PERMISSIONS = ['transcribe-voice-messages', 'schedule-messages', 'force-room-e2e-encryption'] as const;

export const ensureForkPermissions = async (): Promise<void> => {
	for await (const id of FORK_PERMISSIONS) {
		const definition = permissions.find((permission) => permission._id === id);
		if (definition) {
			await Permissions.create(definition._id, [...definition.roles]);
		}
	}
};
