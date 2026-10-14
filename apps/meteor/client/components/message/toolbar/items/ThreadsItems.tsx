import type { IRoom, ISubscription, IMessage } from '@rocket.chat/core-typings';

import ForwardMessageAction from './actions/ForwardMessageAction';
import JumpToMessageAction from './actions/JumpToMessageAction';
import QuoteMessageAction from './actions/QuoteMessageAction';
import ReactionMessageAction from './actions/ReactionMessageAction';
import RemindMessageAction from './actions/RemindMessageAction';

export type ThreadsItemsProps = {
	message: IMessage;
	room: IRoom;
	subscription: ISubscription | undefined;
	onChangeMenuVisibility?: (visible: boolean) => void;
};

const ThreadsItems = ({ message, room, subscription, onChangeMenuVisibility }: ThreadsItemsProps) => {
	return (
		<>
			<ReactionMessageAction message={message} room={room} subscription={subscription} onChangeMenuVisibility={onChangeMenuVisibility} />
			<QuoteMessageAction message={message} subscription={subscription} />
			<ForwardMessageAction message={message} room={room} />
			<RemindMessageAction message={message} subscription={subscription} />
			{!message.tmid && <JumpToMessageAction id='jump-to-message' message={message} />}
		</>
	);
};

export default ThreadsItems;
