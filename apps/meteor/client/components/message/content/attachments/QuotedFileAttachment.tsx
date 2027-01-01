import type { FileAttachmentProps } from '@rocket.chat/core-typings';

import FileAttachment from './FileAttachment';
import type { AudioAttachmentSource } from './file/AudioAttachment';
import { useQuotedHistoryFile } from '../../../../lib/files/useQuotedHistoryFile';

type Props = { quoteLink?: string; sourceId: string; attachment: FileAttachmentProps; source?: AudioAttachmentSource };

const QuotedFileAttachment = ({ sourceId, attachment, source, quoteLink }: Props) => {
	const file = useQuotedHistoryFile(sourceId, attachment, quoteLink);
	return <FileAttachment {...file} id={file.fileId ?? sourceId} source={source} />;
};

export default QuotedFileAttachment;
