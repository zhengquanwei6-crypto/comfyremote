import asyncio, os
os.environ.setdefault('TENCENT_REGION', 'ap-shanghai')
from tencent_client import call_tencent_api

async def t(action, payload):
    try:
        r = await call_tencent_api(action, payload)
        print('OK ', action, payload, '->', str(r)[:600])
    except Exception as e:
        print('ERR', action, payload, '->', str(e)[:300])

async def main():
    # Try common shapes for Cloud Studio DescribeWorkspaces.
    await t('DescribeWorkspaces', {})
    await t('DescribeWorkspaces', {'Limit': 5})
    await t('DescribeWorkspaces', {'PageNumber': 1, 'PageSize': 5})
    await t('DescribeWorkspaces', {'PageIndex': 1, 'PageSize': 5})
    await t('DescribeWorkspaces', {'Limit': 5, 'Offset': 0})
    # Try alternate action names.
    await t('DescribeSpaces', {})
    await t('DescribeWorkspaceList', {})

asyncio.run(main())
