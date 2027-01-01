import type { MessageAttachmentBase } from '@rocket.chat/core-typings';
import { isFileAttachment, isQuoteAttachment } from '@rocket.chat/core-typings';
import { Suspense, lazy, memo } from 'react';

import DefaultAttachment from './DefaultAttachment';
import FileAttachment from './FileAttachment';
import { QuoteAttachment } from './QuoteAttachment';
import type { AudioAttachmentSource } from './file/AudioAttachment';

const QuotedFileAttachment = lazy(() => import('./QuotedFileAttachment'));

export type AttachmentsItemProps = {
	attachment: MessageAttachmentBase;
	id: string | undefined;
	path: string;
	quoteLink?: string;
	source?: AudioAttachmentSource;
};

const AttachmentsItem = ({ attachment, id, path, source, quoteLink }: AttachmentsItemProps) => {
	if (isFileAttachment(attachment)) {
		if ((quoteLink !== undefined || attachment.historySourceId) && !attachment.encryption) {
			const sourceId = attachment.historySourceId ?? attachment.fileId ?? attachment.title_link?.match(/\/file-upload\/([^/]+)\//)?.[1];
			if (sourceId) {
				return (
					<Suspense fallback={<FileAttachment id={id} source={source} {...attachment} />}>
						<QuotedFileAttachment quoteLink={quoteLink} sourceId={sourceId} attachment={attachment} source={source} />
					</Suspense>
				);
			}
		}
		return <FileAttachment id={id} source={source} {...attachment} />;
	}

	if (isQuoteAttachment(attachment)) {
		return <QuoteAttachment attachment={attachment} source={source} path={path} />;
	}

	return <DefaultAttachment {...attachment} collapseKey={source?.mid ? `${source.mid}-${path}` : undefined} />;
};

export default memo(AttachmentsItem);
