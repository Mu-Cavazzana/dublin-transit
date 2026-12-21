import { MessagePage } from '@/components/message-page';

export default function NotFound() {
  return (
    <MessagePage title="Page not found">
      There is nothing at this address. Go back to the map to find a stop.
    </MessagePage>
  );
}
