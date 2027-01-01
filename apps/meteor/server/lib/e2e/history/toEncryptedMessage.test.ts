import { describe, it } from 'node:test';

import type { IMessage, MessageAttachment } from '@rocket.chat/core-typings';
import { expect } from 'chai';

import { isEncryptableHistoryMessage, toEncryptedMessage, toEncryptedPinNotice } from './toEncryptedMessage';
import type { ReencryptedFile } from './toEncryptedMessage';

/** Stands in for the history key: the payload it was asked to encrypt is kept so tests can look inside. */
const sealed: Record<string, unknown>[] = [];
const encrypt = async (payload: Record<string, unknown>) => {
	sealed.push(payload);
	return { algorithm: 'rc.v2.aes-sha2' as const, kid: 'history-1', iv: 'iv', ciphertext: `sealed#${sealed.length - 1}` };
};
const opened = (content: { ciphertext: string }) => sealed[Number(content.ciphertext.split('#')[1])];

const message = (extra: Partial<IMessage>): IMessage =>
	({ _id: 'm1', rid: 'r1', msg: '', ts: new Date(0), _updatedAt: new Date(0), u: { _id: 'u1', username: 'alice' }, ...extra }) as IMessage;

const reencrypted = (extra: Partial<ReencryptedFile> = {}): ReencryptedFile => ({
	replaces: 'old1',
	stored: { _id: 'new1', name: 'hash1', type: 'application/octet-stream', size: 15, format: '', typeGroup: 'application' },
	path: '/file-upload/new1/hash1',
	original: { name: 'notes.txt', type: 'text/plain', size: 15, format: '' },
	encryption: { key: { kty: 'oct', k: 'k1' }, iv: 'iv1' },
	sha256: 'sha1',
	...extra,
});

describe('isEncryptableHistoryMessage', () => {
	it('takes text, attachments and files', () => {
		expect(isEncryptableHistoryMessage(message({ msg: 'hi' }))).to.be.true;
		expect(isEncryptableHistoryMessage(message({ attachments: [{ text: 'x' }] }))).to.be.true;
		expect(isEncryptableHistoryMessage(message({ files: [{ _id: 'f', name: 'n', type: 't', size: 1, format: '' }] }))).to.be.true;
	});

	it('leaves alone a message with nothing to protect', () => {
		expect(isEncryptableHistoryMessage(message({}))).to.be.false;
	});

	it('keeps the only file of a legacy message even with an empty files array', async () => {
		const file = { _id: 'old1', name: 'notes.txt', type: 'text/plain', size: 15, format: 'TXT' };
		for (const files of [undefined, []]) {
			const legacy = message({ file, files });
			expect(isEncryptableHistoryMessage(legacy)).to.be.true;
			const copy = reencrypted();
			const change = await toEncryptedMessage(legacy, { reencrypted: [copy], removedFileIds: [], encrypt });
			expect(change.files).to.deep.equal([copy.stored]);
			expect(opened(change.content)).to.have.nested.property('attachments[0].fileId', copy.stored._id);
		}
	});

	it('leaves alone an interactive message, whose blocks no client can read from encrypted content', () => {
		expect(isEncryptableHistoryMessage(message({ msg: 'pick one', blocks: [{ type: 'divider' }] as IMessage['blocks'] }))).to.be.false;
	});
});

describe('toEncryptedMessage', () => {
	it('moves the text and attachments of a message into the encrypted content', async () => {
		const attachments: MessageAttachment[] = [{ text: 'from a bot', ts: new Date(5) }];

		const change = await toEncryptedMessage(message({ msg: 'secret', attachments }), { reencrypted: [], removedFileIds: [], encrypt });

		expect(opened(change.content)).to.deep.equal({ msg: 'secret', attachments });
		expect(change).to.not.have.property('attachments');
		expect(change).to.not.have.property('files');
	});

	it('does not carry an empty attachment list', async () => {
		const change = await toEncryptedMessage(message({ msg: 'secret', attachments: [] }), { reencrypted: [], removedFileIds: [], encrypt });

		expect(opened(change.content)).to.deep.equal({ msg: 'secret' });
	});

	it('drops a quote the readers rebuild from the link in the text, so it is not shown twice', async () => {
		const link = 'https://chat.example/group/plans?msg=abc';
		const quote = { text: 'quoted', message_link: link, author_name: 'bob' } as MessageAttachment;
		const other = { text: 'kept' } as MessageAttachment;

		const change = await toEncryptedMessage(message({ msg: `[ ](${link}) reply`, attachments: [quote, other] }), {
			reencrypted: [],
			removedFileIds: [],
			encrypt,
			rebuiltByReaders: (asked) => asked === link,
		});

		expect(opened(change.content)).to.deep.equal({ msg: `[ ](${link}) reply`, attachments: [other] });
	});

	it('keeps a quote the readers cannot rebuild, and takes its hidden link out of the text so that nobody sees it twice', async () => {
		const link = 'https://chat.example/group/elsewhere?msg=abc';
		const quote = { text: 'forwarded from a room the readers are not in', message_link: link } as MessageAttachment;

		const change = await toEncryptedMessage(message({ msg: `[ ](${link})\nlook at this`, attachments: [quote] }), {
			reencrypted: [],
			removedFileIds: [],
			encrypt,
			rebuiltByReaders: () => false,
		});

		expect(opened(change.content)).to.deep.equal({ msg: 'look at this', attachments: [quote] });
	});

	it('keeps every quote when it is not told which ones the readers rebuild', async () => {
		const link = 'https://chat.example/group/plans?msg=abc';
		const quote = { text: 'quoted', message_link: link } as MessageAttachment;

		const change = await toEncryptedMessage(message({ msg: `[ ](${link}) reply`, attachments: [quote] }), {
			reencrypted: [],
			removedFileIds: [],
			encrypt,
		});

		expect(opened(change.content)).to.deep.equal({ msg: 'reply', attachments: [quote] });
	});

	it('leaves in the text a link to the quoted message that the author wrote out', async () => {
		const link = 'https://chat.example/group/elsewhere?msg=abc';
		const quote = { text: 'quoted', message_link: link } as MessageAttachment;

		const change = await toEncryptedMessage(message({ msg: `as said in ${link}`, attachments: [quote] }), {
			reencrypted: [],
			removedFileIds: [],
			encrypt,
			rebuiltByReaders: () => false,
		});

		expect(opened(change.content)).to.deep.equal({ msg: `as said in ${link}`, attachments: [quote] });
	});

	it('keeps a quote whose link is not in the text, because nothing would rebuild it', async () => {
		const quote = { text: 'quoted', message_link: 'https://chat.example/group/plans?msg=abc' } as MessageAttachment;

		const change = await toEncryptedMessage(message({ msg: 'reply', attachments: [quote] }), {
			reencrypted: [],
			removedFileIds: [],
			encrypt,
		});

		expect(opened(change.content)).to.deep.equal({ msg: 'reply', attachments: [quote] });
	});

	it('points a file message at the encrypted copy of its file, the way a client would have sent it', async () => {
		const original = { _id: 'old1', name: 'notes.txt', type: 'text/plain', size: 15, format: '', typeGroup: 'text' };
		const change = await toEncryptedMessage(
			message({
				msg: 'see the notes',
				file: original,
				files: [original],
				attachments: [
					{
						title: 'notes.txt',
						title_link: '/file-upload/old1/notes.txt',
						title_link_download: true,
						type: 'file',
						description: 'legacy description',
						descriptionMd: [{ type: 'PARAGRAPH', value: [{ type: 'PLAIN_TEXT', value: 'legacy description' }] }],
						format: 'TXT',
						size: 15,
						fileId: 'old1',
					} as MessageAttachment,
				],
			}),
			{ reencrypted: [reencrypted()], removedFileIds: [], encrypt },
		);

		expect(opened(change.content)).to.deep.equal({
			msg: 'see the notes',
			attachments: [
				{
					title: 'notes.txt',
					title_link: '/file-upload/new1/hash1',
					title_link_download: true,
					type: 'file',
					description: 'legacy description',
					format: 'TXT',
					size: 15,
					fileId: 'new1',
					encryption: { key: { kty: 'oct', k: 'k1' }, iv: 'iv1' },
					hashes: { sha256: 'sha1' },
				},
			],
			files: [{ _id: 'new1', name: 'notes.txt', type: 'text/plain', size: 15, format: '' }],
			file: { _id: 'new1', name: 'notes.txt', type: 'text/plain', size: 15, format: '' },
		});
		expect(change.files).to.deep.equal([reencrypted().stored]);
		expect(change.attachments).to.deep.equal([
			{
				title: 'hash1',
				title_link: '/file-upload/new1/hash1',
				title_link_download: true,
				type: 'file',
				format: 'file',
				size: 15,
				fileId: 'new1',
			},
		]);
	});

	it('shows an image from its encrypted original and forgets the thumbnail', async () => {
		const original = { _id: 'old1', name: 'cat.jpg', type: 'image/jpeg', size: 9000, format: 'jpeg', typeGroup: 'image' };
		const thumb = { _id: 'thumb1', name: 'thumb-cat.jpg', type: 'image/png', size: 300, format: 'png', typeGroup: 'thumb' };
		const change = await toEncryptedMessage(
			message({
				file: original,
				files: [original, thumb],
				attachments: [
					{
						title: 'cat.jpg',
						type: 'file',
						title_link: '/file-upload/old1/cat.jpg',
						title_link_download: true,
						image_url: '/file-upload/thumb1/cat.jpg',
						image_type: 'image/png',
						image_size: 300,
						image_dimensions: { width: 480, height: 320 },
						image_preview: 'tiny',
					} as MessageAttachment,
				],
			}),
			{
				reencrypted: [reencrypted({ original: { name: 'cat.jpg', type: 'image/jpeg', size: 9000, format: 'jpeg' } })],
				removedFileIds: ['thumb1'],
				encrypt,
			},
		);

		const [attachment] = opened(change.content).attachments as Record<string, unknown>[];
		expect(attachment).to.include({
			title_link: '/file-upload/new1/hash1',
			image_url: '/file-upload/new1/hash1',
			image_type: 'image/jpeg',
			image_size: 9000,
			image_preview: 'tiny',
			fileId: 'new1',
		});
		expect(attachment.image_dimensions).to.deep.equal({ width: 480, height: 320 });
		expect(change.files).to.deep.equal([reencrypted().stored]);
	});

	it('rewrites audio and video links too', async () => {
		const change = await toEncryptedMessage(
			message({
				files: [{ _id: 'old1', name: 'a.mp3', type: 'audio/mpeg', size: 1, format: '' }],
				attachments: [
					{
						title: 'a.mp3',
						type: 'file',
						title_link: '/file-upload/old1/a.mp3',
						audio_url: '/file-upload/old1/a.mp3',
						audio_type: 'audio/mpeg',
					},
					{
						title: 'v.mp4',
						type: 'file',
						title_link: '/file-upload/old2/v.mp4',
						video_url: '/file-upload/old2/v.mp4',
						video_type: 'video/mp4',
					},
				] as MessageAttachment[],
			}),
			{
				reencrypted: [
					reencrypted(),
					reencrypted({
						replaces: 'old2',
						path: '/file-upload/new2/hash2',
						stored: { ...reencrypted().stored, _id: 'new2', name: 'hash2' },
					}),
				],
				removedFileIds: [],
				encrypt,
			},
		);

		const [audio, video] = opened(change.content).attachments as Record<string, unknown>[];
		expect(audio).to.include({ audio_url: '/file-upload/new1/hash1', title_link: '/file-upload/new1/hash1' });
		expect(video).to.include({ video_url: '/file-upload/new2/hash2', title_link: '/file-upload/new2/hash2', fileId: 'new2' });
	});

	it('reads the file of a message from before messages listed their files', async () => {
		const original = { _id: 'old1', name: 'notes.txt', type: 'text/plain', size: 15, format: '' };
		const change = await toEncryptedMessage(
			message({
				file: original,
				attachments: [{ title: 'notes.txt', type: 'file', title_link: '/file-upload/old1/notes.txt' } as MessageAttachment],
			}),
			{ reencrypted: [reencrypted()], removedFileIds: [], encrypt },
		);

		const content = opened(change.content);
		expect((content.attachments as MessageAttachment[])[0]).to.include({ title_link: '/file-upload/new1/hash1', fileId: 'new1' });
		expect(content.files).to.deep.equal([{ _id: 'new1', name: 'notes.txt', type: 'text/plain', size: 15, format: '' }]);
		expect(change.files).to.deep.equal([reencrypted().stored]);
	});

	it('gives a file that no attachment shows an attachment of its own, so that the message still leads to it', async () => {
		const original = { _id: 'old1', name: 'notes.txt', type: 'text/plain', size: 15, format: '' };
		const change = await toEncryptedMessage(message({ msg: 'see the notes', file: original, files: [original] }), {
			reencrypted: [reencrypted()],
			removedFileIds: [],
			encrypt,
		});

		expect(opened(change.content).attachments).to.deep.equal([
			{
				title: 'notes.txt',
				title_link: '/file-upload/new1/hash1',
				title_link_download: true,
				type: 'file',
				format: 'TXT',
				size: 15,
				fileId: 'new1',
				encryption: { key: { kty: 'oct', k: 'k1' }, iv: 'iv1' },
				hashes: { sha256: 'sha1' },
			},
		]);
	});

	it('leaves a file it could not store again where it was, text still encrypted', async () => {
		const kept = { _id: 'lost', name: 'gone.bin', type: 'application/zip', size: 1, format: '' };
		const moved = { _id: 'old1', name: 'notes.txt', type: 'text/plain', size: 15, format: '' };
		const keptAttachment = {
			title: 'gone.bin',
			type: 'file',
			title_link: '/file-upload/lost/gone.bin',
			fileId: 'lost',
		} as MessageAttachment;
		const change = await toEncryptedMessage(
			message({
				msg: 'two files',
				file: kept,
				files: [kept, moved],
				attachments: [keptAttachment, { title: 'notes.txt', type: 'file', title_link: '/file-upload/old1/notes.txt' } as MessageAttachment],
			}),
			{ reencrypted: [reencrypted()], removedFileIds: [], encrypt },
		);

		const content = opened(change.content);
		expect((content.attachments as unknown[])[0]).to.deep.equal(keptAttachment);
		expect(content.files).to.deep.equal([kept, { _id: 'new1', name: 'notes.txt', type: 'text/plain', size: 15, format: '' }]);
		expect(change.files).to.deep.equal([kept, reencrypted().stored]);
	});

	it('does not touch the stored files of a message when none was stored again', async () => {
		const file = { _id: 'old1', name: 'notes.txt', type: 'text/plain', size: 15, format: '' };
		const attachment = { title: 'notes.txt', type: 'file', title_link: '/file-upload/old1/notes.txt' } as MessageAttachment;

		const change = await toEncryptedMessage(message({ file, files: [file], attachments: [attachment] }), {
			reencrypted: [],
			removedFileIds: [],
			encrypt,
		});

		expect(opened(change.content)).to.deep.equal({ msg: '', attachments: [attachment] });
		expect(change).to.not.have.property('files');
		expect(change).to.not.have.property('attachments');
	});
});

describe('toEncryptedPinNotice', () => {
	it('hides the copy of the pinned text', async () => {
		const ts = new Date(7);
		const notice = message({
			t: 'message_pinned',
			attachments: [
				{
					text: 'pinned secret',
					author_name: 'bob',
					author_icon: '/avatar/bob',
					ts,
					attachments: [{ title: 'cat.jpg' }],
				} as MessageAttachment,
			],
		});

		const attachments = await toEncryptedPinNotice(notice, encrypt);

		expect(attachments).to.have.lengthOf(1);
		const [pinned] = attachments as Record<string, any>[];
		expect(pinned).to.include({ text: '', author_name: 'bob', author_icon: '/avatar/bob', ts });
		expect(pinned.attachments).to.deep.equal([]);
		expect(opened(pinned.content)).to.deep.equal({ msg: 'pinned secret' });
	});

	it('has nothing to do for a notice without a copy', async () => {
		expect(await toEncryptedPinNotice(message({ t: 'message_pinned' }), encrypt)).to.be.undefined;
		expect(await toEncryptedPinNotice(message({ t: 'message_pinned', attachments: [] }), encrypt)).to.be.undefined;
	});
});
