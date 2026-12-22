import { Suspense } from 'react';
import TaOffer from '@/components/strategy/TaOffer';

// ?doc=target-audience (default), workshop-offer or partnership-offer picks which document opens.
// The old ?doc=offer still works and opens the Partnership Offer.
export default function TaOfferPage() {
  return <Suspense><TaOffer /></Suspense>;
}
