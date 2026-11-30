import type { Profile } from './lib/data';
import SalespersonApplicationApproval from './SalespersonApplicationApproval';
export default function FullTimeApplicationApproval({ scope, profile }: { scope: string; profile: Profile }) {
  return <SalespersonApplicationApproval scope={scope} profile={profile} employmentType="full_time" />;
}
