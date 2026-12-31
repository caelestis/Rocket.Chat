import { Stack, Text } from '@rocket.chat/fuselage';
import type { ReactNode } from 'react';

const TONE_COLORS = {
	neutral: undefined,
	muted: 'hint',
	success: 'status-font-on-success',
	warning: 'status-font-on-warning',
	danger: 'status-font-on-danger',
} as const;

export type StateWithDetailsProps = {
	/** How the state reads at a glance: `warning` and `danger` ask the reader to act */
	tone?: keyof typeof TONE_COLORS;
	state: ReactNode;
	/** The lines that explain the state */
	details?: string[];
};

/**
 * The state of something in a table cell, with the lines that explain it underneath in smaller text.
 */
const StateWithDetails = ({ tone = 'neutral', state, details = [] }: StateWithDetailsProps) => (
	<Stack gap='x2'>
		<Text color={TONE_COLORS[tone]}>{state}</Text>
		{details.map((detail) => (
			<Text key={detail} fontScale='c1' color='hint'>
				{detail}
			</Text>
		))}
	</Stack>
);

export default StateWithDetails;
