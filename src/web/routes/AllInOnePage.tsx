import { useSearchParams } from 'react-router';
import { WallPage } from './WallPage';

export default function AllInOnePage() {
  const [params] = useSearchParams();
  let guestOrigin: string | undefined;
  try {
    const url = new URL(params.get('guestOrigin') ?? window.location.origin);
    if (url.protocol === 'https:' && !url.username && !url.password &&
      url.hostname !== 'localhost' && url.hostname !== '[::1]' && !url.hostname.startsWith('127.')) {
      guestOrigin = url.origin;
    }
  } catch {
    // The wall explains how to configure a missing guest origin.
  }
  return <WallPage allInOne guestOrigin={guestOrigin} />;
}
