import { Readable, Writable } from 'node:stream';
import { afterEach, beforeEach, describe, it } from 'node:test';

import type { IUpload } from '@rocket.chat/core-typings';
import { expect } from 'chai';
import proxyquire from 'proxyquire';
import sinon from 'sinon';

const sandbox = sinon.createSandbox();

const getReadStream = sandbox.stub();
const getStoreByName = sandbox.stub();

const { pipeStoredFile, tap } = proxyquire.noCallThru().load('./storedFile', {
	'../../media/file-upload': { FileUpload: { getStoreByName } },
});

const upload = { _id: 'f1', store: 'GridFS:Uploads' } as IUpload;

/** Keeps what reaches the end of the pipe. */
const collector = () => {
	const pieces: Buffer[] = [];
	const sink = new Writable({
		write(chunk: Buffer, _encoding, done) {
			pieces.push(chunk);
			done();
		},
	});
	return { sink, contents: () => Buffer.concat(pieces) };
};

const failureOf = async (attempt: Promise<unknown>): Promise<Error | undefined> => {
	try {
		await attempt;
		return undefined;
	} catch (error) {
		return error as Error;
	}
};

describe('pipeStoredFile', () => {
	let clock: sinon.SinonFakeTimers;

	beforeEach(() => {
		sandbox.reset();
		getStoreByName.returns({ store: { getReadStream } });
		clock = sandbox.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
	});

	afterEach(() => {
		clock.restore();
	});

	it('hands the whole file to the stages, in order, and tells how many bytes the store held', async () => {
		getReadStream.resolves(Readable.from([Buffer.from('abc'), Buffer.from('de')]));
		const seen: string[] = [];
		const { sink, contents } = collector();

		const size = await pipeStoredFile(upload, [tap((chunk: Buffer) => seen.push(chunk.toString())), sink]);

		expect(size).to.equal(5);
		expect(contents().toString()).to.equal('abcde');
		expect(seen.join('')).to.equal('abcde');
		expect(getStoreByName.calledOnceWith('GridFS:Uploads')).to.be.true;
		expect(getReadStream.calledOnceWith('f1', upload)).to.be.true;
	});

	it('fails, rather than pass a file cut short for the whole file, when the store errs half way', async () => {
		let sent = false;
		getReadStream.resolves(
			new Readable({
				read() {
					if (sent) {
						this.destroy(new Error('connection lost'));
						return;
					}
					sent = true;
					this.push(Buffer.from('ab'));
				},
			}),
		);

		const error = await failureOf(pipeStoredFile(upload, [collector().sink]));

		expect(error).to.be.instanceOf(Error).with.property('message', 'connection lost');
	});

	it('fails when the store cannot open the file', async () => {
		getReadStream.rejects(new Error('FileNotFound'));

		const error = await failureOf(pipeStoredFile(upload, [collector().sink]));

		expect(error).to.be.instanceOf(Error).with.property('message', 'FileNotFound');
	});

	it('leaves the stages holding nothing when it fails, even before the file was opened', async () => {
		getReadStream.rejects(new Error('FileNotFound'));
		const { sink } = collector();
		const first = tap(() => undefined);

		await failureOf(pipeStoredFile(upload, [first, sink]));

		expect(first.closed).to.be.true;
		expect(sink.closed).to.be.true;
	});

	it('gives up on a store that goes silent in the middle of a file', async () => {
		// Hands over only what the test pushes, and never ends.
		const source = new Readable({ read: () => undefined });
		source.push(Buffer.from('ab'));
		getReadStream.resolves(source);

		const reading = failureOf(pipeStoredFile(upload, [collector().sink]));
		await clock.tickAsync(59 * 1000);
		source.push(Buffer.from('cd'));
		await clock.tickAsync(59 * 1000);
		source.push(Buffer.from('ef'));
		await clock.tickAsync(61 * 1000);

		expect(await reading)
			.to.be.instanceOf(Error)
			.with.property('message')
			.that.includes('f1');
		expect(source.destroyed).to.be.true;
	});

	it('gives up on a store that never opens the file', async () => {
		getReadStream.returns(new Promise(() => undefined));

		const reading = failureOf(pipeStoredFile(upload, [collector().sink]));
		await clock.tickAsync(61 * 1000);

		expect(await reading).to.be.instanceOf(Error);
	});
});
