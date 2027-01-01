import type { EncryptedContent } from './IMessage';
import type { IRocketChatRecord } from './IRocketChatRecord';
import type { IUser } from './IUser';

export interface IUpload extends IRocketChatRecord {
	typeGroup?: string;
	description?: string;
	type?: string;
	name?: string;
	aliases?: string;
	extension?: string;
	complete?: boolean;
	rid?: string;
	contactId?: string;
	uid?: string;
	uploading?: boolean;
	userId?: string;
	progress?: number;
	etag?: string;
	size?: number;
	identify?: {
		format?: string;
		size?: {
			width: number;
			height: number;
		};
		pages?: number;
	};
	store?: string;
	path?: string;
	token?: string;
	uploadedAt?: Date;
	modifiedAt?: Date;
	expiresAt?: Date;
	url?: string;
	originalStore?: string;
	originalId?: string;
	message_id?: string;
	instanceId?: string;
	AmazonS3?: {
		path: string;
	};
	s3?: {
		path: string;
	};
	GoogleStorage?: {
		path: string;
	};
	googleCloudStorage?: {
		path: string;
	};
	content?: EncryptedContent;
	/** Set on the files of a message that was deleted while the workspace keeps deleted messages: such a file is not listed in its room. */
	_hidden?: boolean;
	/** The image a thumbnail was made from. */
	originalFileId?: string;
	/** On an encrypted copy the server made: the file stored in the clear it replaces, and that file's thumbnails, until they are removed. */
	replacesFileIds?: string[];
	/** Allows members to resolve a historical reference after the original file has been removed. */
	historySourceId?: string;
	encryption?: {
		iv: string;
		key: JsonWebKey;
	};
	hashes?: {
		sha256: string;
	};
	federation?: {
		mxcUri: string;
		mrid: string;
		serverName: string;
		mediaId: string;
	};
}

export interface IUploadWithUser extends IUpload {
	user?: Pick<IUser, '_id' | 'name' | 'username'>;
}

export interface IE2EEUpload extends IUpload {
	content: EncryptedContent;
}

export type IUploadToConfirm = Pick<IUpload, '_id' | 'name' | 'content'>;

export const isE2EEUpload = (upload: IUpload): upload is IE2EEUpload => Boolean(upload?.content?.ciphertext && upload?.content?.algorithm);
