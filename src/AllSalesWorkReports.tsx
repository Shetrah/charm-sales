import type { Profile } from './lib/data';
import WorkReportShared from './WorkReportShared';

export default function AllSalesWorkReports({ scope, profile }: { scope: string; profile: Profile }) {
  return (
    <WorkReportShared
      scope={scope}
      profile={profile}
      employmentType="all"
      title="Field Sales Daily Reports"
      titleZh="销售外勤每日报告"
      eyebrow="SALES · ADMINISTRATOR FRAMEWORK · ALL SALESPEOPLE"
    />
  );
}
