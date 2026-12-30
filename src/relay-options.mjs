export const permissionModes = [
  { id: 'read-only', label: '请求批准', approvalPolicy: 'on-request', approvalsReviewer: 'user', sandbox: 'read-only', sandboxPolicy: { type: 'readOnly' } },
  { id: 'workspace-write', label: '帮我批准', approvalPolicy: 'on-request', approvalsReviewer: 'auto_review', sandbox: 'workspace-write', sandboxPolicy: { type: 'workspaceWrite', networkAccess: false } },
  { id: 'danger-full-access', label: '完全访问', approvalPolicy: 'never', approvalsReviewer: 'user', sandbox: 'danger-full-access', sandboxPolicy: { type: 'dangerFullAccess' } }
];

function parseJsonObject(value) {
  if (!value) return null;
  if (typeof value === 'object' && !Array.isArray(value)) return value;
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || (!trimmed.startsWith('{') && !trimmed.startsWith('['))) return null;
  try {
    const parsed = JSON.parse(trimmed);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function normalizePermissionFromPolicy(sandboxPolicy, approvalPolicy = null, activePermissionProfile = null) {
  const activeProfile = parseJsonObject(activePermissionProfile);
  const profileId = activeProfile?.id || (typeof activePermissionProfile === 'string' ? activePermissionProfile : null);
  if (profileId === ':danger-full-access') return 'danger-full-access';
  if (profileId === ':workspace') return 'workspace-write';
  if (profileId === ':read-only') return 'read-only';

  const sp = parseJsonObject(sandboxPolicy) || (typeof sandboxPolicy === 'string' ? { type: sandboxPolicy } : null);
  if (!sp?.type) return null;
  switch (sp.type) {
    case 'dangerFullAccess':
    case 'danger-full-access':
    case 'disabled':
      return 'danger-full-access';
    case 'workspaceWrite':
    case 'workspace-write':
      return 'workspace-write';
    case 'readOnly':
    case 'read-only':
      return 'read-only';
    case 'managed': {
      const fs = sp.file_system || sp.fileSystem;
      if (fs?.type === 'full') return 'danger-full-access';
      if (Array.isArray(fs?.entries) && fs.entries.some(entry => entry?.access === 'write')) return 'workspace-write';
      return 'read-only';
    }
    case 'externalSandbox':
    case 'external-sandbox':
      return (sp.networkAccess || sp.network_access) === 'enabled' ? 'danger-full-access' : 'workspace-write';
    default:
      return null;
  }
}

export function availablePermissions(requirements) {
  return permissionModes.filter(mode => (!requirements?.allowedSandboxModes || requirements.allowedSandboxModes.includes(mode.sandbox))
    && (!requirements?.allowedApprovalPolicies || requirements.allowedApprovalPolicies.includes(mode.approvalPolicy)));
}

export function validateOptions(body, catalog = {}) {
  const result = {};
  if (body.model) {
    const model = catalog.models?.find(item => item.model === body.model || item.id === body.model);
    if (!model) throw new Error('该设备没有提供这个模型，请刷新模型列表。');
    result.model = model.model || model.id;
    if (body.effort) {
      if (!model.supportedReasoningEfforts?.some(item => item.reasoningEffort === body.effort)) throw new Error('该模型不支持这个推理强度。');
      result.effort = body.effort;
    }
  } else if (body.effort) throw new Error('请先选择模型，再选择推理强度。');
  if (body.serviceTier) {
    const model=catalog.models?.find(item=>(item.model || item.id) === result.model);
    if (body.serviceTier !== 'default' && (!model?.serviceTiers?.some(tier=>tier.id === body.serviceTier) || catalog.fastModeEnabled === false)) throw new Error('该模型或设备不支持这个 Fast 档位。');
    result.serviceTier=body.serviceTier;
  }
  if (body.permission) {
    if (!availablePermissions(catalog.requirements).some(item => item.id === body.permission)) throw new Error('该设备不允许使用这个权限。');
    result.permission = body.permission;
  }
  return result;
}

export function threadOptions(command) {
  const options = {};
  if (command.model) options.model = command.model;
  if (command.effort) options.config = {model_reasoning_effort:command.effort};
  if (command.serviceTier) options.serviceTier = command.serviceTier === 'default' ? null : command.serviceTier;
  const permission = permissionModes.find(item => item.id === command.permission);
  if (permission) Object.assign(options, { approvalPolicy: permission.approvalPolicy, approvalsReviewer: permission.approvalsReviewer, sandbox: permission.sandbox });
  return options;
}

export function confirmedThreadSettings(result) {
  const settings={};
  if(result.model)settings.nativeModel=result.model;
  if(Object.hasOwn(result,'reasoningEffort'))settings.nativeEffort=result.reasoningEffort;
  const permission=normalizePermissionFromPolicy(result.sandbox || result.sandboxPolicy || result.permissionProfile, result.approvalPolicy, result.activePermissionProfile);
  if(permission)settings.nativePermission=permission;
  return settings;
}

export function turnOptions(command) {
  const options = {};
  if (command.model) options.model = command.model;
  if (command.effort) options.effort = command.effort;
  if (command.serviceTier) options.serviceTier = command.serviceTier === 'default' ? null : command.serviceTier;
  if (command.cwd) options.cwd = command.cwd;
  const permission = permissionModes.find(item => item.id === command.permission);
  if (permission) Object.assign(options, { approvalPolicy: permission.approvalPolicy, approvalsReviewer: permission.approvalsReviewer, sandboxPolicy: { ...permission.sandboxPolicy,
    ...(permission.id === 'workspace-write' && command.cwd ? { writableRoots: [command.cwd] } : {}) } });
  return options;
}
