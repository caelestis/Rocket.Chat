import { GenericTable } from '@rocket.chat/ui-client';
import type { ComponentProps } from 'react';

/** Keep space for the name next to the checkbox. GenericTable scrolls the remaining columns horizontally. */
const RoomsTable = (props: ComponentProps<typeof GenericTable>) => <GenericTable {...props} style={{ minWidth: '64rem' }} />;

export default RoomsTable;
