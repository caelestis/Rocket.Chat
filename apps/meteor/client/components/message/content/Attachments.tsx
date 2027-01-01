import type { MessageAttachmentBase } from '@rocket.chat/core-typings';

import AttachmentsItem from './attachments/AttachmentsItem';
import type { AudioAttachmentSource } from './attachments/file/AudioAttachment';

export type AttachmentsProps = {
	attachments: MessageAttachmentBase[];
	id?: string | undefined;
	source?: AudioAttachmentSource;
	/** Prefixes nested attachments' collapse-state keys so they don't collide with the top-level ones. */
	keyPrefix?: string;
	quoteLink?: string;
};

const Attachments = ({ attachments, id, source, keyPrefix, quoteLink }: AttachmentsProps) => {
	return (
		<>
			{attachments?.map((attachment, index) => {
				const path = keyPrefix ? `${keyPrefix}-${index}` : String(index);
				// A message with several files carries one `fileId` per attachment; the message-level
				// id only identifies the first file, which would send every click to the gallery of that one.
				const ownId = 'fileId' in attachment && typeof attachment.fileId === 'string' ? attachment.fileId : id;
				return <AttachmentsItem key={index} quoteLink={quoteLink} id={ownId} attachment={{ ...attachment }} source={source} path={path} />;
			})}
		</>
	);
};

export default Attachments;
