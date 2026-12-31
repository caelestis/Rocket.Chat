import { Transform } from 'node:stream';
import type { Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import type { IUpload } from '@rocket.chat/core-typings';

import { FileUpload } from '../../media/file-upload';

/** How long a store may hand over nothing before it is taken for stuck, so that one file cannot hold up a room for ever. */
const SILENCE_BEFORE_GIVING_UP_MS = 60 * 1000;

/** Lets the bytes of a stream through, showing each piece to `see`. */
export const tap = (see: (chunk: Buffer) => void): Transform =>
	new Transform({
		transform(chunk: Buffer, _encoding, done) {
			see(chunk);
			done(null, chunk);
		},
	});

/** Has a stream let go of what it holds, such as an open file, and tells when it did. */
const released = (stream: Transform | Writable): Promise<void> =>
	new Promise((resolve) => {
		if (stream.closed) {
			resolve();
			return;
		}

		stream.once('close', () => resolve());
		stream.destroy();
	});

/**
 * Passes a stored file through `stages` and tells how many bytes the store handed over. It fails
 * when the store errs or goes silent, so that a file cut short is never taken for the whole file.
 * When it fails the stages hold nothing any more, so the caller can clean up after them.
 */
export const pipeStoredFile = async (upload: IUpload, stages: (Transform | Writable)[]): Promise<number> => {
	const giveUp = new AbortController();
	const silence = setTimeout(() => giveUp.abort(), SILENCE_BEFORE_GIVING_UP_MS);
	const stuck = new Promise<never>((_resolve, reject) => {
		giveUp.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
	});
	stuck.catch(() => undefined);

	let size = 0;
	const meter = tap((chunk) => {
		size += chunk.length;
		silence.refresh();
	});

	try {
		const opening = Promise.resolve(FileUpload.getStoreByName(upload.store).store.getReadStream(upload._id, upload));
		// A store that answers after it was given up on must not be left holding the file open.
		opening.then(
			(late) => giveUp.signal.aborted && late.destroy(),
			() => undefined,
		);

		await pipeline([await Promise.race([opening, stuck]), meter, ...stages], { signal: giveUp.signal });
	} catch (error) {
		await Promise.all(stages.map(released));
		throw giveUp.signal.aborted ? new Error(`The file store stopped answering while it handed over file ${upload._id}`) : error;
	} finally {
		clearTimeout(silence);
	}

	return size;
};
