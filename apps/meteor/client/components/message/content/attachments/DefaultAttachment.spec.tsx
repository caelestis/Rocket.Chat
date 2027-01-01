import type { MessageAttachmentDefault } from '@rocket.chat/core-typings';
import { mockAppRoot } from '@rocket.chat/mock-providers';
import { render, screen } from '@testing-library/react';

import DefaultAttachment from './DefaultAttachment';

const authorCard: MessageAttachmentDefault = {
	author_name: 'Alice',
	author_icon: 'https://chat.example/avatar/alice',
	author_link: 'https://chat.example/group/room?msg=original',
	text: 'Forwarded text',
	mrkdwn_in: ['text'],
};

const renderCard = (attachment: MessageAttachmentDefault) =>
	render(<DefaultAttachment {...attachment} />, { wrapper: mockAppRoot().build() });

describe('DefaultAttachment', () => {
	it('uses the message width for a forwarded author card and preserves the original link', () => {
		renderCard(authorCard);
		expect(screen.getByRole('blockquote')).toHaveStyle('max-width: 100%');
		expect(screen.getByRole('link', { name: 'Alice' })).toHaveAttribute('href', authorCard.author_link);
		expect(screen.getByText('Forwarded text')).toBeVisible();
	});

	it('uses the message width for a file-only forward', () => {
		renderCard({ ...authorCard, text: '' });
		expect(screen.getByRole('blockquote')).toHaveStyle('max-width: 100%');
	});

	it.each([
		{ author_icon: undefined },
		{ mrkdwn_in: undefined },
		{ author_link: 'https://chat.example/profile/alice' },
		{ author_link: 'https://chat.example/group/room?msg=' },
		{ author_link: 'invalid' },
		{ title: 'Integration card' },
		{ image_url: 'https://chat.example/preview.png' },
	])('does not treat an ordinary attachment as a forwarded message (%j)', (props) => {
		renderCard({ ...authorCard, ...props });
		expect(screen.queryByRole('blockquote')).not.toBeInTheDocument();
	});
});
