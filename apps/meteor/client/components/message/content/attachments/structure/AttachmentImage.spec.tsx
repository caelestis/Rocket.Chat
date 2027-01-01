import { mockAppRoot } from '@rocket.chat/mock-providers';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import AttachmentImage from './AttachmentImage';

const image = (src: string) => (
	<AttachmentImage id='photo' src={src} alt='Photo' width={640} height={480} loadImage setLoadImage={jest.fn()} />
);

describe('AttachmentImage', () => {
	it('loads the replacement when a quoted file resolves after the original URL failed', () => {
		const { rerender } = render(image('/file-upload/original/photo.png'), { wrapper: mockAppRoot().build() });
		fireEvent.error(screen.getByRole('img', { name: 'Photo' }));
		expect(screen.getByText('Retry')).toBeInTheDocument();

		const replacement = '/file-decrypt/file-upload/replacement/photo.png';
		rerender(image(replacement));
		expect(screen.getByRole('img', { name: 'Photo' })).toHaveAttribute('src', replacement);
	});

	it('still waits for a manual retry if the failed URL has not changed', async () => {
		const src = '/file-upload/original/photo.png';
		const { rerender } = render(image(src), { wrapper: mockAppRoot().build() });
		fireEvent.error(screen.getByRole('img', { name: 'Photo' }));
		rerender(image(src));
		expect(screen.queryByRole('img', { name: 'Photo' })).not.toBeInTheDocument();

		await userEvent.click(screen.getByText('Retry'));
		expect(screen.getByRole('img', { name: 'Photo' })).toHaveAttribute('src', src);
	});
});
