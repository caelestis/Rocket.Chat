import { NavBarItem } from '@rocket.chat/fuselage';
import { useStableCallback } from '@rocket.chat/fuselage-hooks';
import { useRouter, useCurrentRoutePath, useSetting } from '@rocket.chat/ui-contexts';
import type { HTMLAttributes } from 'react';

export type NavBarItemRemindersPageProps = Omit<HTMLAttributes<HTMLElement>, 'is' | 'color'>;

const NavBarItemRemindersPage = (props: NavBarItemRemindersPageProps) => {
	const router = useRouter();
	const enabled = useSetting('MessageReminders_Enabled', true);
	const handleClick = useStableCallback(() => {
		router.navigate('/reminders');
	});
	const currentRoute = useCurrentRoutePath();
	const active = currentRoute?.includes('/reminders');

	if (!enabled) {
		return null;
	}

	return <NavBarItem {...props} icon='bell' onClick={handleClick} aria-current={active ? 'page' : undefined} pressed={active} />;
};

export default NavBarItemRemindersPage;
