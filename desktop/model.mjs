export const contactFields = {
  name: '姓名', email: '电子邮箱', phone: '联系电话', linkedin: 'LinkedIn 网址',
};

export const sections = {
  education: {
    title: '教育背景', itemName: '教育经历',
    fields: { title: '学校', date: '起止时间', location: '地点', role: '学位或学历', detail: '专业与说明' },
  },
  experience: {
    title: '实习/项目经历', itemName: '实习或项目',
    fields: { title: '公司或项目', date: '起止时间', location: '地点', role: '角色或技术栈', context: '团队或项目性质', detail: '经历概要', bullets: '成果要点，每行一条' },
  },
  skills: { title: 'IT 技能', itemName: '技能', fields: { detail: '技能内容' } },
  awards: { title: '获奖情况', itemName: '奖项', fields: { title: '奖项', date: '获奖时间', detail: '赛事或说明' } },
  other: { title: '其他', itemName: '补充信息', fields: { detail: '补充内容' } },
};

const sample = {
  contact: {
    name: '示例姓名', email: 'you@example.com', phone: '(+86) 1XX-XXXX-XXXX',
    linkedin: 'https://example.com/profile',
  },
  education: [
    { title: '示例大学', date: '2024 -- 至今', location: '示例城市', role: '硕士研究生', detail: '信息与通信工程' },
    { title: '示例理工学院', date: '2020 -- 2024', location: '示例城市', role: '学士', detail: '通信工程' },
  ],
  experience: [
    { title: '示例软件公司', date: '2025 年 3 月 -- 2025 年 5 月', location: '示例城市', role: '后端开发实习', context: '产品研发团队', detail: '参与维护内部应用', bullets: '实现数据导出功能\n优化查询，平均耗时减少 8%\n补充回归测试' },
    { title: '项目示例', date: '2025 年 6 月 -- 至今', role: 'Go, Linux', context: '课程项目', detail: '实现一个分布式任务队列', bullets: '完成任务调度与重试机制\n增加基础监控\n用量化结果说明项目效果' },
    { title: 'LaTeX 简历模板', date: '2026 年 1 月 -- 至今', role: 'LaTeX, JavaScript', context: '个人项目', detail: '编写支持简体中文的简历模板', bullets: '使用 XeLaTeX 生成 PDF\n支持表单编辑和本地预览' },
  ],
  skills: ['编程语言：C == Python > C++ > Java', '平台：Linux', '开发：xxx'].map(detail => ({ detail })),
  awards: [
    { title: '一等奖', detail: '示例竞赛', date: '2025 年 6 月' },
    { title: '其他奖项', date: '2026 年' },
  ],
  other: ['技术博客：https://blog.example.com', '作品集：https://example.com/portfolio', '语言：英语 - 熟练'].map(detail => ({ detail })),
};

export function createDraft() {
  return {
    version: 1,
    contact: { ...sample.contact },
    hiddenContactFields: [],
    sections: Object.entries(sections).map(([id, definition]) => ({
      id,
      title: definition.title,
      hidden: false,
      items: sample[id].map((item, index) => ({ id: `${id}-${index + 1}`, ...item, hiddenFields: [] })),
    })),
  };
}

// The same limits apply to the form, saved drafts, and the compiler input.
export const itemLimit = 100;

export function fieldLimit(field) {
  return field === 'bullets' ? 6000 : field === 'detail' ? 1600 : field === 'linkedin' ? 400 : 160;
}

export function normalizeDraft(value) {
  if (value?.version !== 1) throw new Error('无法读取此版本的简历草稿。');
  const invalid = () => new Error('简历草稿的数据格式有误。');
  const text = (input, key) => {
    if (input === undefined) return '';
    if (typeof input !== 'string' || input.length > fieldLimit(key)) throw invalid();
    return input.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '');
  };
  const fields = (source, definition) => Object.fromEntries(
    Object.keys(definition).map(key => [key, text(source?.[key], key)]),
  );
  const hiddenKeys = (input = [], definition) => {
    const keys = Object.keys(definition);
    if (!Array.isArray(input) || input.length > keys.length || input.some(key => !keys.includes(key))) throw invalid();
    return keys.filter(key => input.includes(key));
  };
  if (!value.contact || !Array.isArray(value.sections) || value.sections.length !== Object.keys(sections).length) throw invalid();
  const sectionIds = new Set();
  const rowIds = new Set();
  const ordered = value.sections.map(section => {
    if (!Object.hasOwn(sections, section?.id) || sectionIds.has(section.id) ||
        (section.hidden !== undefined && typeof section.hidden !== 'boolean') ||
        !Array.isArray(section.items) || section.items.length > itemLimit) throw invalid();
    sectionIds.add(section.id);
    const definition = sections[section.id].fields;
    return {
      id: section.id,
      title: text(section.title, 'title'),
      hidden: section.hidden === true,
      items: section.items.map(item => {
        if (typeof item?.id !== 'string' || !/^[a-z0-9-]{1,80}$/.test(item.id) || rowIds.has(item.id)) throw invalid();
        rowIds.add(item.id);
        return { id: item.id, ...fields(item, definition), hiddenFields: hiddenKeys(item.hiddenFields, definition) };
      }),
    };
  });
  return { version: 1, contact: fields(value.contact, contactFields),
    hiddenContactFields: hiddenKeys(value.hiddenContactFields, contactFields), sections: ordered };
}

export function visibleFields(values, hidden = []) {
  const visible = { ...values };
  for (const key of hidden) visible[key] = '';
  return visible;
}

export function sampleFields(draft) {
  const matches = [];
  const compare = (source, values, labels, prefix, group) => {
    for (const [key, value] of Object.entries(source)) {
      if (value && values[key]?.trim() === value) matches.push({ id: `${prefix}.${key}`, group, label: labels[key] });
    }
  };
  compare(sample.contact, visibleFields(draft.contact, draft.hiddenContactFields), contactFields, 'contact', '个人信息');
  for (const section of draft.sections) {
    if (section.hidden) continue;
    const definition = sections[section.id];
    const baseline = sample[section.id];
    section.items.forEach((item, index) => {
      const originalIndex = baseline.findIndex((_, seedIndex) => item.id === `${section.id}-${seedIndex + 1}`);
      if (originalIndex >= 0) {
        const group = `${section.title.trim() || definition.title} · ${definition.itemName} ${index + 1}`;
        compare(baseline[originalIndex], visibleFields(item, item.hiddenFields), definition.fields, item.id, group);
      }
    });
  }
  return matches;
}

export function checkedUrl(value, scheme) {
  try {
    const url = new URL(scheme === 'mailto' ? `mailto:${value}` : value);
    const valid = scheme === 'mailto'
      ? /^[^\s@?/#]+@[^\s@?/#]+\.[^\s@?/#]+$/u.test(value)
      : ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password;
    // Keep characters representing an existing percent escape, including UTF-8 bytes.
    return valid ? url.href.replace(/[{}\\^]/g, char => encodeURIComponent(char)) : '';
  } catch {
    return '';
  }
}
