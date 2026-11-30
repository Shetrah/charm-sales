import type { Profile } from './lib/data';
import SalespersonApplicationApproval from './SalespersonApplicationApproval';
export default function PartTimeApplicationApproval({ scope, profile }: { scope: string; profile: Profile }) {
  return <SalespersonApplicationApproval scope={scope} profile={profile} employmentType="part_time" />;
}
