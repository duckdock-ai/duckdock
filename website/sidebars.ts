import type { SidebarsConfig } from '@docusaurus/plugin-content-docs';

const sidebars: SidebarsConfig = {
  docs: [
    'index',
    {
      type: 'category',
      label: 'Get started',
      collapsible: false,
      items: [
        'getting-started/install',
        'getting-started/introduction',
        'getting-started/desktop',
        'getting-started/setup',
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
        'concepts/statuses',
        'concepts/agents-and-routes',
        'concepts/task-agents',
        'concepts/pipelines',
        'concepts/review-and-acceptance',
        'concepts/lead-agent',
        'concepts/drafts',
        'concepts/agents-and-connections',
        'concepts/knowledge',
        'concepts/skills-and-plugins',
        'concepts/isolation',
        'concepts/permissions',
        'concepts/rules',
        'concepts/tokens-and-spend',
      ],
    },
    {
      type: 'category',
      label: 'Using DuckDock',
      collapsible: false,
      items: [
        'using/settings',
        'using/find-anything',
        'using/undo-and-trash',
        'using/for-me-and-notifications',
        'using/week',
        'concepts/pipeline-editor',
        'using/code-hosts-and-services',
        'using/improvements',
        'concepts/schedules',
        'concepts/environments',
        'using/updates',
      ],
    },
    {
      type: 'category',
      label: 'Guides',
      collapsible: false,
      items: ['guides/main-chat', 'guides/providers-and-local-models', 'guides/pull-request-and-ci', 'guides/release-many-tasks', 'guides/run-on-a-schedule', 'guides/provider-limits', 'guides/evals', 'guides/write-a-plugin'],
    },
    {
      type: 'category',
      label: 'Reference',
      collapsible: false,
      items: ['concepts/step-types', 'concepts/expressions', 'reference/cli', 'reference/command-api', 'reference/openai-api', 'reference/process-file', 'reference/configuration'],
    },
    {
      type: 'category',
      label: 'Help',
      collapsible: false,
      items: ['reference/troubleshooting', 'reference/faq'],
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
