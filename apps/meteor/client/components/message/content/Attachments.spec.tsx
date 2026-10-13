import { render, screen } from '@testing-library/react';

import Attachments from './Attachments';

jest.mock('./attachments/AttachmentsItem', () => ({ id, attachment }: { id?: string; attachment: { title?: string } }) => (
	<div data-testid='attachment' data-id={id}>
		{attachment.title}
	</div>
));

describe('Attachments', () => {
	it('gives each file attachment its own id so the gallery opens the clicked image', () => {
		render(
			<Attachments
				id='first-file'
				attachments={[
					{ type: 'file', title: 'a.png', title_link: '/f/a', image_url: '/f/a', fileId: 'file-a' } as never,
					{ type: 'file', title: 'b.png', title_link: '/f/b', image_url: '/f/b', fileId: 'file-b' } as never,
				]}
			/>,
		);

		expect(screen.getAllByTestId('attachment').map((node) => node.getAttribute('data-id'))).toEqual(['file-a', 'file-b']);
	});

	it('falls back to the message id for attachments without a file id', () => {
		render(
			<Attachments id='first-file' attachments={[{ type: 'file', title: 'legacy.png', title_link: '/f/l', image_url: '/f/l' } as never]} />,
		);

		expect(screen.getByTestId('attachment').getAttribute('data-id')).toBe('first-file');
	});
});
