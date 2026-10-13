import { settingsRegistry } from '.';

export const createScheduledMessagesSettings = () =>
	settingsRegistry.addGroup('Scheduled_Messages', async function () {
		await this.add('ScheduledMessages_Enabled', true, {
			type: 'boolean',
			public: true,
			i18nDescription: 'ScheduledMessages_Enabled_Description',
		});

		await this.add('ScheduledMessages_MaxDays', 30, {
			type: 'int',
			public: true,
			i18nDescription: 'ScheduledMessages_MaxDays_Description',
		});

		await this.add('ScheduledMessages_MaxPerUser', 50, {
			type: 'int',
			public: true,
			i18nDescription: 'ScheduledMessages_MaxPerUser_Description',
		});
	});
