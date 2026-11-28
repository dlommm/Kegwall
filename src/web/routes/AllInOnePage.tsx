import { useSearchParams } from 'react-router';
import { WallPage } from './WallPage';

export default function AllInOnePage() {
  const [params] = useSearchParams();
  const guestUrl = URL.parse(params.get('guestOrigin') ?? window.location.origin);
  const guestOrigin = guestUrl?.protocol === 'https:' ? guestUrl.origin : undefined;
  return <WallPage allInOne guestOrigin={guestOrigin} />;
}
