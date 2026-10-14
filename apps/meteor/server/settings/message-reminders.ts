import { settingsRegistry } from '.';

export const createMessageRemindersSettings = () =>
	settingsRegistry.addGroup('Message_Reminders', async function () {
		await this.add('MessageReminders_Enabled', true, {
			type: 'boolean',
			public: true,
			i18nDescription: 'MessageReminders_Enabled_Description',
		});

		await this.add('MessageReminders_MaxDays', 365, {
			type: 'int',
			public: true,
			i18nDescription: 'MessageReminders_MaxDays_Description',
		});

		await this.add('MessageReminders_MaxPerUser', 100, {
			type: 'int',
			public: true,
			i18nDescription: 'MessageReminders_MaxPerUser_Description',
		});
	});
