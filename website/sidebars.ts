import type { SidebarsConfig } from '@docusaurus/plugin-content-docs';

const sidebars: SidebarsConfig = {
  docs: [
    'index',
    {
      type: 'category',
      label: 'Getting started',
      collapsible: false,
      items: [
        'getting-started/install',
        'getting-started/desktop',
        'getting-started/setup',
        'getting-started/introduction',
        'getting-started/first-project',
        'getting-started/first-task',
        'getting-started/ask-the-agent',
      ],
    },
    {
      type: 'category',
      label: 'Concepts',
      collapsible: false,
      items: [
        'concepts/projects',
        'concepts/tasks',
        'concepts/pipelines',
        'concepts/step-types',
        'concepts/pipeline-editor',
        'concepts/expressions',
        'concepts/agents-and-connections',
        'concepts/review-and-acceptance',
        'concepts/knowledge',
        'concepts/skills-and-plugins',
        'concepts/environments',
        'concepts/isolation',
        'concepts/schedules',
      ],
    },
    {
      type: 'category',
      label: 'Guides',
      collapsible: false,
      items: ['guides/pull-request-and-ci', 'guides/release-many-tasks', 'guides/run-on-a-schedule', 'guides/provider-limits', 'guides/write-a-plugin'],
    },
    {
      type: 'category',
      label: 'Reference',
      collapsible: false,
      items: ['reference/cli', 'reference/command-api', 'reference/configuration', 'reference/troubleshooting'],
    },
    {
      type: 'category',
      label: 'Project',
      collapsible: false,
      items: ['project/licence', 'project/contributing', 'project/releases', 'project/security'],
    },
  ],
};

export default sidebars;
