UPDATE `chat_messages` SET `state` = 'stopped', `messages` = '[]' WHERE `state` = 'waiting_approval';
