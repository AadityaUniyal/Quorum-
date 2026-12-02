import React from 'react';
import { SiteNav } from './SiteNav';
import { Hero } from './Hero';
import { ProofStory } from './ProofStory';
import { Results } from './Results';
import { Architecture } from './Architecture';
import { Closing } from './Closing';
import { AuthDialog } from './AuthDialog';
import { TryIt } from './TryIt';
import { Warmup } from './Warmup';

/** Marketing page. Server component; each section that needs scroll or state is its own client island. */
export function Landing() {
  return (
    <div className="bg-black text-white">
      <SiteNav />
      <Hero />
      <ProofStory />
      <Results />
      <Architecture />
      <Closing />
      <AuthDialog />
      <TryIt />
      <Warmup />
    </div>
  );
}
