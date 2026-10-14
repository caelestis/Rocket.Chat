import type { IRoom, ISubscription, IMessage } from '@rocket.chat/core-typings';

import ForwardMessageAction from './actions/ForwardMessageAction';
import QuoteMessageAction from './actions/QuoteMessageAction';
import ReactionMessageAction from './actions/ReactionMessageAction';
import RemindMessageAction from './actions/RemindMessageAction';
import ReplyInThreadMessageAction from './actions/ReplyInThreadMessageAction';

export type DefaultItemsProps = {
	message: IMessage;
	room: IRoom;
	subscription: ISubscription | undefined;
	onChangeMenuVisibility?: (visible: boolean) => void;
};

const DefaultItems = ({ message, room, subscription, onChangeMenuVisibility }: DefaultItemsProps) => {
	return (
		<>
			<ReactionMessageAction message={message} room={room} subscription={subscription} onChangeMenuVisibility={onChangeMenuVisibility} />
			<QuoteMessageAction message={message} subscription={subscription} />
			<ReplyInThreadMessageAction message={message} room={room} subscription={subscription} />
			<ForwardMessageAction message={message} room={room} />
			<RemindMessageAction message={message} subscription={subscription} />
		</>
	);
};

export default DefaultItems;
