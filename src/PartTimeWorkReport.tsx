import type { Profile } from './lib/data';
import WorkReportShared from './WorkReportShared';

export default function PartTimeWorkReport({ scope, profile }: { scope: string; profile: Profile }) {
  return (
    <WorkReportShared
      scope={scope}
      profile={profile}
      employmentType="part_time"
      title="Part-Time Sales Work Report"
      titleZh="兼职销售工作汇报"
      eyebrow="SALES · ADMINISTRATOR FRAMEWORK · PART-TIME"
    />
  );
}
