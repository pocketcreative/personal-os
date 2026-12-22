import { redirect } from 'next/navigation';

// The old vsl board. Every type now lives on the Content Director board.
export default function Page() { redirect('/media?f=vsl'); }
