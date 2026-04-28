const API_BASE = 'http://localhost:3000/api';

async function login() {
  const res = await fetch(`${API_BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'admin123' })
  });
  const data = await res.json();
  return data.data.accessToken;
}

const categories = [
  { id: 1,  name: '物理服务器' },
  { id: 2,  name: '云服务器' },
  { id: 3,  name: '虚拟机' },
  { id: 4,  name: '网络设备' },
  { id: 5,  name: '负载均衡' },
  { id: 6,  name: 'CDN' },
  { id: 7,  name: 'DNS' },
  { id: 8,  name: '存储设备' },
  { id: 9,  name: '对象存储' },
  { id: 10, name: '软件资产' },
  { id: 11, name: '数据库' },
  { id: 12, name: '中间件' },
  { id: 13, name: '域名' },
  { id: 14, name: 'SSL证书' },
  { id: 15, name: '安全设备' },
  { id: 16, name: '机房设施' },
  { id: 17, name: '终端设备' }
];

const environments = ['production', 'staging', 'development', 'office'];
const manufacturers = ['Dell', 'HP', 'Huawei', 'Lenovo', 'Cisco', 'H3C'];
const cloudProviders = ['Aliyun', 'AWS', 'Tencent', 'Huawei'];
const regions = ['cn-hangzhou', 'cn-beijing', 'cn-shanghai', 'cn-shenzhen'];

function rand(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function randIP() {
  return `${rand([10, 172, 192])}.${Math.floor(Math.random()*255)}.${Math.floor(Math.random()*255)}.${Math.floor(Math.random()*255)}`;
}

function randDate(start, end) {
  const d = new Date(start + Math.random() * (end - start));
  return d.toISOString().split('T')[0];
}

function randInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function genAssetCode(cat, seq) {
  const prefix = ['SRV', 'VM', 'VIRT', 'NET', 'LB', 'CDN', 'DNS', 'STO', 'OSS', 'SOFT', 'DB', 'MW', 'DOM', 'CERT', 'SEC', 'FAC', 'TERM'][cat.id - 1];
  return `${prefix}-${String(seq).padStart(4, '0')}`;
}

async function createAsset(token, asset) {
  const res = await fetch(`${API_BASE}/assets`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`
    },
    body: JSON.stringify(asset)
  });
  return res.json();
}

// ===== 分类专属字段生成函数 =====
function buildPhysical(asset, seq) {
  asset.server_role = rand(['web', 'api', 'database', 'cache', 'gateway', 'k8s-node']);
  asset.environment = rand(environments);
  asset.primary_ip = randIP();
  asset.hostname = `srv-${String(seq).padStart(4,'0')}`;
  asset.os_name = rand(['CentOS 7.9', 'Ubuntu 22.04', 'Rocky Linux 8', 'Debian 12']);
  asset.os_type = rand(['Linux', 'Windows']);
  asset.manufacturer = rand(manufacturers);
  asset.model = `${rand(['PowerEdge', 'ProLiant', 'TaiShan', 'ThinkSystem'])} ${rand(['650', '380', '228H'])}`;
  asset.serial_number = `SN${Date.now()}${seq}`;
  asset.cpu = rand([32, 64, 128]);
  asset.cpu_model = rand(['Intel Xeon Gold 6248', 'AMD EPYC 7543', 'Intel Xeon Silver 4314']);
  asset.memory = randInt(128, 512) * 1024;
  asset.disk_info = `${rand([4, 8, 12, 24])}x${rand([480, 960, 1920])}GB ${rand(['SSD', 'NVMe', 'SAS'])}`;
  asset.cabinet_location = `${rand(['A','B','C'])}-${String(randInt(1,20)).padStart(2,'0')}-${String(randInt(1,40)).padStart(2,'0')}`;
  asset.idc_location = `${rand(['华北北京', '华东上海', '华南深圳'])}-T${rand([1,2,3])}`;
  asset.management_ip = `172.16.${randInt(1,255)}.${randInt(1,255)}`;
  asset.management_interface = rand(['iDRAC', 'iLO', 'IPMI', 'HIM']);
  asset.power_supply = rand([750, 1200, 1600]);
  asset.purchase_date = randDate(new Date('2020-01-01').getTime(), new Date('2024-12-31').getTime());
  asset.warranty_expiry = randDate(new Date('2026-01-01').getTime(), new Date('2028-12-31').getTime());
  asset.purchase_price = randInt(3, 30) * 10000;
  asset.supplier = rand(['联想', '戴尔', '惠普', '华为']);
  asset.assignee = rand(['张三', '李四', '王五', '赵六']);
  asset.business_line = rand(['电商', '金融', '游戏', '企业']);
  asset.team = rand(['基础架构', '运维', '研发']);
  asset.remarks = `物理服务器-${seq}，用于${asset.environment}环境`;
}

function buildCloud(asset, seq) {
  asset.server_role = rand(['web', 'api', 'database', 'cache']);
  asset.environment = rand(environments);
  asset.primary_ip = randIP();
  asset.hostname = `ecs-${String(seq).padStart(4,'0')}`;
  asset.cloud_provider = rand(cloudProviders);
  asset.region_id = rand(regions);
  asset.zone_id = `${asset.region_id}-${rand(['a','b','c'])}`;
  asset.instance_id = `i-${Math.random().toString(36).substr(2,17)}`;
  asset.instance_type = rand(['ecs.g6.large', 'ecs.g6.xlarge', 'ecs.g6.2xlarge', 'ecs.c7.large']);
  asset.os_name = rand(['CentOS 7.9', 'Ubuntu 22.04', 'Windows Server 2019']);
  asset.os_type = rand(['Linux', 'Windows']);
  asset.cpu = rand([2, 4, 8, 16]);
  asset.memory = rand([4096, 8192, 16384, 32768]);
  asset.vpc_id = `vpc-${Math.random().toString(36).substr(2,8)}`;
  asset.vswitch_id = `vsw-${Math.random().toString(36).substr(2,8)}`;
  asset.private_ip = randIP();
  asset.public_ip = randIP();
  asset.bandwidth = randInt(1, 100);
  asset.internet_charge_type = rand(['PayByTraffic', 'PayByBandwidth']);
  asset.instance_charge_type = rand(['PostPaid', 'PrePaid']);
  asset.creation_time = randDate(new Date('2022-01-01').getTime(), new Date('2024-06-01').getTime());
  asset.expired_time = randDate(new Date('2025-06-01').getTime(), new Date('2027-12-31').getTime());
  asset.purchase_date = randDate(new Date('2022-01-01').getTime(), new Date('2024-12-31').getTime());
  asset.purchase_price = randInt(2, 15) * 10000;
  asset.supplier = rand(['阿里云', '腾讯云', '华为云', 'AWS']);
  asset.assignee = rand(['张三', '李四', '王五', '赵六']);
  asset.business_line = rand(['电商', '金融', '游戏', '企业']);
  asset.team = rand(['基础架构', '运维']);
  asset.remarks = `云服务器-${seq}，${asset.cloud_provider} ${asset.region_id}`;
}

function buildVirtual(asset, seq) {
  asset.server_role = rand(['web', 'api', 'cache', 'middleware']);
  asset.environment = rand(environments);
  asset.host_server = `物理服务器-${String(randInt(1,15)).padStart(3,'0')}`;
  asset.virtual_platform = rand(['VMware ESXi', 'KVM', 'Hyper-V', 'Proxmox']);
  asset.vm_spec = `${rand([2,4,8,16])}vCPU/${rand([4,8,16,32])}GB/100GB`;
  asset.cpu = rand([2, 4, 8, 16]);
  asset.memory = rand([4096, 8192, 16384, 32768]);
  asset.system_disk = randInt(40, 200);
  asset.data_disks = randInt(100, 1000);
  asset.host_ip = randIP();
  asset.resource_pool = rand(['Production-Pool', 'Dev-Pool', 'Test-Pool']);
  asset.purchase_date = randDate(new Date('2021-01-01').getTime(), new Date('2024-12-31').getTime());
  asset.purchase_price = randInt(1, 5) * 10000;
  asset.supplier = rand(['VMware', '微软', 'Red Hat']);
  asset.assignee = rand(['张三', '李四', '王五']);
  asset.business_line = rand(['电商', '金融', '游戏', '企业']);
  asset.team = rand(['运维', '研发', '基础架构']);
  asset.remarks = `虚拟机-${seq}，宿主机${asset.host_server}`;
}

function buildNetwork(asset, seq) {
  asset.server_role = rand(['switch', 'router', 'firewall']);
  asset.environment = rand(environments);
  asset.network_device_type = rand(['交换机', '路由器', '防火墙', '无线AC']);
  asset.manufacturer = rand(['Cisco', 'H3C', 'Huawei', 'Juniper']);
  asset.model = `${rand(['Catalyst', 'S5720', 'NE40E', 'MX'])}-${rand(['9300','3280','08'])}`;
  asset.serial_number = `SN${Date.now()}${seq}`;
  asset.port_count = `${rand([24,48])}x1GE+${rand([2,4])}x10GE`;
  asset.bandwidth = rand([10, 40, 100, 400]);
  asset.firmware_version = `V${rand(['7.1','8.0','9.0'])}.${rand([1,2,3])}.${rand([1,2,3,4])}`;
  asset.management_ip = `172.16.${randInt(1,50)}.1`;
  asset.management_vlan = `VLAN${rand([1,10,100])}`;
  asset.cabinet_location = `${rand(['核心','汇聚','接入'])}-${String(randInt(1,10)).padStart(2,'0')}`;
  asset.idc_location = `${rand(['华北北京','华东上海','华南深圳'])}-T${rand([1,2,3])}`;
  asset.power_info = `双电源 ${rand([600,1200])}W`;
  asset.purchase_date = randDate(new Date('2019-01-01').getTime(), new Date('2024-12-31').getTime());
  asset.purchase_price = randInt(2, 20) * 10000;
  asset.supplier = rand(['思科', '华三', '华为']);
  asset.assignee = rand(['张三', '李四', '网络组']);
  asset.business_line = rand(['企业', '金融', '教育']);
  asset.team = '网络组';
  asset.remarks = `网络设备-${seq}，${asset.network_device_type}`;
}

function buildLB(asset, seq) {
  asset.server_role = 'gateway';
  asset.environment = rand(environments);
  asset.lb_type = rand(['SLB', 'ALB', 'CLB']);
  asset.lb_spec = rand(['slb.s1.small', 'slb.s2.medium', 'slb.s3.large']);
  asset.lb_protocol = rand(['TCP', 'HTTP', 'HTTPS']);
  asset.port = rand([80, 443, 8080, 8443]);
  asset.backend_port = rand([8080, 8090, 9000]);
  asset.bandwidth = randInt(10, 500);
  asset.region_id = rand(regions);
  asset.primary_ip = randIP();
  asset.purchase_date = randDate(new Date('2021-01-01').getTime(), new Date('2024-12-31').getTime());
  asset.purchase_price = randInt(1, 10) * 10000;
  asset.supplier = rand(['阿里云', 'AWS', '腾讯云']);
  asset.assignee = rand(['张三', '李四', '基础架构组']);
  asset.business_line = rand(['电商', '金融', '游戏']);
  asset.team = rand(['基础架构', '运维']);
  asset.remarks = `负载均衡-${seq}，${asset.lb_type} ${asset.region_id}`;
}

function buildCDN(asset, seq) {
  asset.server_role = 'cdn';
  asset.environment = rand(environments);
  asset.cdn_provider = rand(['阿里云CDN', '腾讯云CDN', 'Cloudflare', 'AWS CloudFront']);
  asset.cdn_domain = `cdn${seq}.example.com`;
  asset.cdn_type = rand(['web', 'download', 'vod']);
  asset.origin_host = `origin${randInt(1,20)}.example.com`;
  asset.origin_type = rand(['domain', 'ip', 'oss']);
  asset.origin_protocol = rand(['http', 'https', 'follow']);
  asset.cdn_port = rand(['80', '443']);
  asset.cdn_bandwidth = randInt(100, 5000);
  asset.cdn_charge_type = rand(['流量', '带宽', '月95']);
  asset.purchase_date = randDate(new Date('2021-01-01').getTime(), new Date('2024-12-31').getTime());
  asset.purchase_price = randInt(1, 8) * 10000;
  asset.supplier = rand(['阿里云', '腾讯云', 'Cloudflare']);
  asset.assignee = rand(['张三', '李四', '前端组']);
  asset.business_line = rand(['电商', '游戏', '教育']);
  asset.team = rand(['前端组', '运维']);
  asset.remarks = `CDN-${seq}，${asset.cdn_provider} ${asset.cdn_domain}`;
}

function buildDNS(asset, seq) {
  asset.server_role = 'dns';
  asset.environment = rand(environments);
  asset.dns_provider = rand(['阿里云DNS', '腾讯云DNSPod', 'AWS Route53', 'Cloudflare']);
  asset.domain = `zone${seq}.com`;
  asset.dns_type = rand(['A', 'AAAA', 'CNAME', 'MX', 'TXT']);
  asset.dns_value = randIP();
  asset.dns_host = rand(['@', 'www', `ns${randInt(1,3)}`]);
  asset.dns_ttl = rand([600, 3600, 86400]);
  asset.dns_priority = rand([10, 20, 30]);
  asset.dns_line = rand(['default', 'telecom', 'unicom', 'mobile']);
  asset.dns_status = 'enabled';
  asset.purchase_date = randDate(new Date('2018-01-01').getTime(), new Date('2023-12-31').getTime());
  asset.purchase_price = randInt(0.1, 2) * 10000;
  asset.supplier = rand(['阿里云', '腾讯云', 'AWS']);
  asset.assignee = rand(['张三', '李四', '运维组']);
  asset.business_line = rand(['电商', '金融', '企业']);
  asset.team = '运维组';
  asset.remarks = `DNS-${seq}，${asset.dns_provider} ${asset.domain}`;
}

function buildStorage(asset, seq) {
  asset.server_role = 'storage';
  asset.environment = rand(environments);
  asset.storage_type = rand(['NAS', 'SAN', 'DAS', '对象存储']);
  asset.manufacturer = rand(['Dell EMC', 'HPE', 'Huawei', 'NetApp']);
  asset.model = `${rand(['PowerVault', 'MSA', 'OceanStor', 'ONTAP'])}-${rand(['500', '2000', '8000'])}`;
  asset.serial_number = `SN${Date.now()}${seq}`;
  asset.total_capacity = randInt(10, 500) * 1024;
  asset.used_capacity = Math.floor(asset.total_capacity * rand([0.3, 0.5, 0.7, 0.85]));
  asset.raid_config = rand(['RAID 5', 'RAID 10', 'RAID 6', 'RAID 50']);
  asset.disk_type = `${rand([12, 24, 36])}x${rand([480, 960, 1920, 3840])}GB ${rand(['SSD', 'NVMe', 'SAS'])}`;
  asset.management_ip = `172.16.${randInt(50,99)}.${randInt(1,255)}`;
  asset.cabinet_location = `${rand(['存储-A','存储-B'])}-${String(randInt(1,10)).padStart(2,'0')}`;
  asset.idc_location = `${rand(['华北北京', '华东上海', '华南深圳'])}-T${rand([1,2])}`;
  asset.purchase_date = randDate(new Date('2019-01-01').getTime(), new Date('2024-12-31').getTime());
  asset.purchase_price = randInt(5, 50) * 10000;
  asset.supplier = rand(['戴尔', '惠普', '华为', 'NetApp']);
  asset.assignee = rand(['张三', '李四', '存储组']);
  asset.business_line = rand(['金融', '游戏', '企业']);
  asset.team = '存储组';
  asset.remarks = `存储设备-${seq}，${asset.storage_type} ${(asset.total_capacity/1024).toFixed(0)}TB`;
}

function buildOSS(asset, seq) {
  asset.server_role = 'storage';
  asset.environment = rand(environments);
  asset.oss_provider = rand(['阿里云OSS', 'AWS S3', '腾讯云COS', '华为云OBS']);
  asset.bucket_name = `bucket-${rand(['prod','dev','backup','log','media'])}-${String(seq).padStart(4,'0')}`;
  asset.oss_region = rand(regions);
  asset.oss_endpoint = `oss-${asset.oss_region}.aliyuncs.com`;
  asset.oss_storage_type = rand(['Standard', 'IA', 'Archive', 'ColdArchive']);
  asset.oss_acl = rand(['private', 'public-read']);
  asset.oss_capacity = randInt(100, 5000);
  asset.oss_used = Math.floor(asset.oss_capacity * rand([0.1, 0.3, 0.5, 0.8]));
  asset.oss_traffic = randInt(100, 5000);
  asset.oss_cdn_enabled = rand(['true', 'false']);
  asset.oss_static_website = rand(['true', 'false']);
  asset.purchase_date = randDate(new Date('2021-01-01').getTime(), new Date('2024-12-31').getTime());
  asset.purchase_price = randInt(1, 20) * 10000;
  asset.supplier = rand(['阿里云', 'AWS', '腾讯云', '华为云']);
  asset.assignee = rand(['张三', '李四', '存储组']);
  asset.business_line = rand(['电商', '游戏', '金融']);
  asset.team = rand(['基础架构', '运维']);
  asset.remarks = `对象存储-${seq}，${asset.oss_provider} ${asset.bucket_name}`;
}

function buildSoftware(asset, seq) {
  asset.server_role = 'software';
  asset.environment = rand(environments);
  asset.software_type = rand(['操作系统', '数据库', '中间件', '办公软件', '开发工具', '安全软件']);
  asset.software_name = rand(['Windows Server 2022', 'RHEL 8', 'Ubuntu Server 22.04', 'CentOS Stream 9', 'SQL Server 2022']);
  asset.software_version = rand(['2022', '8.0', '22.04', '9.0']);
  asset.license_type = rand(['永久授权', '订阅', '免费开源', '按CPU核数']);
  asset.license_count = rand([10, 50, 100, 500, 1000]);
  asset.used_count = Math.floor(asset.license_count * rand([0.5, 0.7, 0.9]));
  asset.expiry_date = randDate(new Date('2025-01-01').getTime(), new Date('2028-12-31').getTime());
  asset.purchase_date = randDate(new Date('2020-01-01').getTime(), new Date('2024-12-31').getTime());
  asset.purchase_price = randInt(1, 30) * 10000;
  asset.supplier = rand(['微软', 'Red Hat', 'Canonical', '阿里云']);
  asset.assignee = rand(['张三', '李四', '运维组']);
  asset.business_line = rand(['电商', '金融', '游戏', '企业']);
  asset.team = rand(['运维', '研发', '基础架构']);
  asset.remarks = `软件资产-${seq}，${asset.software_name} ${asset.software_version}`;
}

function buildDatabase(asset, seq) {
  asset.server_role = 'database';
  asset.environment = rand(environments);
  asset.db_type = rand(['MySQL', 'PostgreSQL', 'Oracle', 'Redis', 'MongoDB', 'Elasticsearch', 'ClickHouse']);
  asset.db_version = rand(['8.0.32', '13.7', '19c', '7.0', '6.2', '8.0', '23.10']);
  asset.db_name = `db_${rand(['app','user','order','log','warehouse','cache'])}${seq}`;
  asset.db_host = randIP();
  asset.db_port = (asset.db_type === 'MySQL' || asset.db_type === 'MariaDB') ? 3306 :
                   asset.db_type === 'PostgreSQL' ? 5432 :
                   asset.db_type === 'Redis' ? 6379 :
                   asset.db_type === 'MongoDB' ? 27017 :
                   asset.db_type === 'Elasticsearch' ? 9200 :
                   asset.db_type === 'ClickHouse' ? 8123 : 1521;
  asset.db_charset = rand(['utf8mb4', 'utf8', 'latin1']);
  asset.db_max_connections = rand([100, 500, 1000, 2000]);
  asset.db_data_size = randInt(10, 2000);
  asset.db_backup = rand(['每日全量', '每日增量+周全量', '实时备份']);
  asset.db_ha = rand(['单机', '主从', '双主', '集群']);
  asset.purchase_date = randDate(new Date('2020-01-01').getTime(), new Date('2024-12-31').getTime());
  asset.purchase_price = randInt(2, 50) * 10000;
  asset.supplier = rand(['阿里云', '腾讯云', '华为云', '自建']);
  asset.assignee = rand(['张三', '李四', 'DBA组']);
  asset.business_line = rand(['电商', '金融', '游戏', '企业']);
  asset.team = 'DBA组';
  asset.remarks = `数据库-${seq}，${asset.db_type} ${asset.db_version}，${asset.db_host}:${asset.db_port}`;
}

function buildMiddleware(asset, seq) {
  asset.server_role = 'middleware';
  asset.environment = rand(environments);
  asset.middleware_type = rand(['Nginx', 'Apache', 'Tomcat', 'Kafka', 'RocketMQ', 'RabbitMQ', 'Zookeeper', 'Consul', 'MinIO']);
  asset.middleware_version = rand(['1.20.1', '2.4.54', '9.0.72', '3.5.0', '5.3.0', '3.9.1', '1.6.0']);
  asset.middleware_name = `${asset.middleware_type.toLowerCase()}-${String(seq).padStart(3,'0')}`;
  asset.middleware_host = randIP();
  asset.middleware_port = asset.middleware_type === 'Kafka' ? 9092 :
                          asset.middleware_type === 'RabbitMQ' ? 5672 :
                          asset.middleware_type === 'Zookeeper' ? 2181 :
                          asset.middleware_type === 'MinIO' ? 9000 :
                          rand([80, 443, 8080, 9090]);
  asset.middleware_nodes = rand([1, 3, 5, 7]);
  asset.middleware_deploy = rand(['物理机', '虚拟机', '容器', 'K8s']);
  asset.purchase_date = randDate(new Date('2021-01-01').getTime(), new Date('2024-12-31').getTime());
  asset.purchase_price = randInt(0, 20) * 10000;
  asset.supplier = rand(['自建', 'Red Hat', 'Apache', 'Confluent']);
  asset.assignee = rand(['张三', '李四', '中间件组']);
  asset.business_line = rand(['电商', '金融', '游戏', '企业']);
  asset.team = rand(['基础架构', '中间件组', '运维']);
  asset.remarks = `中间件-${seq}，${asset.middleware_type} ${asset.middleware_version}`;
}

function buildDomain(asset, seq) {
  asset.server_role = 'domain';
  asset.environment = rand(environments);
  asset.domain_name = `${rand(['www','api','cdn','img','shop','pay','user','admin','m','v'])}${seq}.example.com`;
  asset.domain_type = rand(['主域名', '子域名', '测试域名']);
  asset.domain_registrar = rand(['阿里云万网', '腾讯云', 'AWS', 'GoDaddy']);
  asset.domain_reg_date = randDate(new Date('2015-01-01').getTime(), new Date('2022-12-31').getTime());
  asset.domain_expiry_date = randDate(new Date('2026-01-01').getTime(), new Date('2029-12-31').getTime());
  asset.domain_renew_status = rand(['正常', '待续费']);
  asset.domain_dns_provider = rand(['阿里云DNS', '腾讯云DNSPod', 'Cloudflare DNS']);
  asset.domain_icp = `ICP${rand(['京','沪','粤','浙'])}${rand(['XXXX','XXXX','XXXX'])}`;
  asset.purchase_date = asset.domain_reg_date;
  asset.purchase_price = randInt(0.05, 0.5) * 10000;
  asset.assignee = rand(['张三', '李四', '运维组']);
  asset.business_line = rand(['电商', '金融', '游戏', '企业']);
  asset.team = '运维组';
  asset.remarks = `域名-${seq}，${asset.domain_name}，${asset.domain_registrar}`;
}

function buildCert(asset, seq) {
  asset.server_role = 'certificate';
  asset.environment = rand(environments);
  asset.cert_domain = `*.example${seq}.com`;
  asset.cert_type = rand(['DV', 'OV', 'EV']);
  asset.cert_brand = rand(["Let's Encrypt", 'DigiCert', 'GeoTrust', '阿里云证书', '腾讯云证书']);
  asset.cert_issue_date = randDate(new Date('2023-01-01').getTime(), new Date('2024-06-01').getTime());
  asset.cert_expire_date = randDate(new Date('2025-06-01').getTime(), new Date('2027-12-31').getTime());
  asset.cert_renew_status = rand(['正常', '30天内到期', '已过期', '自动续期']);
  asset.cert_file = `cert_${seq}.pem`;
  asset.cert_key_file = `private_${seq}.key`;
  asset.cert_domains = `example${seq}.com\nwww.example${seq}.com`;
  asset.cert_service = rand(['Nginx', 'ALB', 'CDN', 'API Gateway']);
  asset.purchase_date = asset.cert_issue_date;
  asset.purchase_price = randInt(0, 2) * 10000;
  asset.assignee = rand(['张三', '李四', '安全组']);
  asset.business_line = rand(['电商', '金融', '游戏', '企业']);
  asset.team = '安全组';
  asset.remarks = `SSL证书-${seq}，${asset.cert_domain}，${asset.cert_brand}`;
}

function buildSecurity(asset, seq) {
  asset.server_role = 'security';
  asset.environment = rand(environments);
  asset.security_type = rand(['防火墙', 'WAF', 'IDS/IPS', '堡垒机', '漏洞扫描', '日志审计']);
  asset.manufacturer = rand(['Hillstone', 'Palo Alto', 'Fortinet', '阿里云', '腾讯云']);
  asset.model = `${rand(['StoneFire', 'PA-3220', 'FortiGate', '云防火墙'])}`;
  asset.serial_number = `SN${Date.now()}${seq}`;
  asset.throughput = randInt(1, 100);
  asset.management_ip = `172.16.${randInt(100,150)}.${randInt(1,255)}`;
  asset.cabinet_location = `${rand(['边界-A','边界-B','核心'])}-${String(randInt(1,5)).padStart(2,'0')}`;
  asset.idc_location = `${rand(['华北北京', '华东上海', '华南深圳'])}-T${rand([1,2])}`;
  asset.purchase_date = randDate(new Date('2019-01-01').getTime(), new Date('2024-12-31').getTime());
  asset.purchase_price = randInt(5, 50) * 10000;
  asset.supplier = rand(['Hillstone', 'Palo Alto', 'Fortinet', '阿里云']);
  asset.assignee = rand(['张三', '李四', '安全组']);
  asset.business_line = rand(['金融', '游戏', '企业', '电商']);
  asset.team = '安全组';
  asset.remarks = `安全设备-${seq}，${asset.security_type} ${asset.throughput}Gbps`;
}

function buildFacility(asset, seq) {
  asset.server_role = 'facility';
  asset.environment = rand(environments);
  asset.facility_type = rand(['精密空调', 'UPS', 'PDU', '发电机', '动环监控', '消防']);
  asset.manufacturer = rand(['Liebert', '艾默生', '施耐德', '维谛']);
  asset.model = `${rand(['CRV4', 'Adapt4', 'Galaxy'])}-${rand(['20', '30', '50', '100'])}`;
  asset.serial_number = `SN${Date.now()}${seq}`;
  asset.power_capacity = randInt(10, 200);
  asset.management_ip = `172.16.${randInt(150,180)}.${randInt(1,255)}`;
  asset.install_location = `${rand(['A区','B区','C区'])}${rand(['1号','2号','3号'])}`;
  asset.idc_location = `${rand(['华北北京', '华东上海', '华南深圳'])}-T${rand([1,2,3])}`;
  asset.purchase_date = randDate(new Date('2018-01-01').getTime(), new Date('2024-12-31').getTime());
  asset.purchase_price = randInt(5, 100) * 10000;
  asset.supplier = rand(['艾默生', '施耐德', '维谛', '华为']);
  asset.assignee = rand(['张三', '李四', '物业组']);
  asset.business_line = rand(['企业', '金融', '教育']);
  asset.team = '物业组';
  asset.remarks = `机房设施-${seq}，${asset.facility_type} ${asset.power_capacity}kW`;
}

function buildTerminal(asset, seq) {
  asset.server_role = 'terminal';
  asset.environment = rand(environments);
  asset.terminal_type = rand(['台式机', '笔记本', '服务器', '打印机', '扫描枪', '摄像头', '考勤机']);
  asset.manufacturer = rand(['Dell', 'Lenovo', 'HP', 'Apple', 'Canon', 'Hikvision']);
  asset.model = `${rand(['OptiPlex', 'ThinkCentre', 'ProBook', 'MacBook Pro'])}`;
  asset.serial_number = `SN${Date.now()}${seq}`;
  if (rand([true, false])) {
    asset.cpu_model = rand(['Intel i7-11700', 'Intel i5-12400', 'AMD Ryzen 5 5600X', 'Apple M1']);
    asset.memory = randInt(8, 64) * 1024;
    asset.disk_info = `${randInt(256, 1024)}GB SSD`;
  }
  asset.mac_address = Array.from({length:6}, () => Math.floor(Math.random()*256).toString(16).padStart(2,'0')).join(':');
  asset.terminal_department = rand(['研发部', '市场部', '财务部', '行政部', '运维部']);
  asset.terminal_location = `${rand(['总部', '分部'])}${rand(['3层','5层','10层'])}${rand(['301','502','1001'])}室`;
  asset.purchase_date = randDate(new Date('2021-01-01').getTime(), new Date('2024-12-31').getTime());
  asset.purchase_price = randInt(0.3, 2) * 10000;
  asset.supplier = rand(['京东', '戴尔官网', '联想官网', '苹果官网']);
  asset.assignee = rand(['张三', '李四', '王五', '赵六', '钱七']);
  asset.business_line = rand(['企业']);
  asset.team = rand(['研发', '市场', '财务', '行政', '运维']);
  asset.remarks = `终端设备-${seq}，${asset.terminal_type} ${asset.manufacturer}`;
}

async function main() {
  const token = await login();
  console.log('Logged in, creating 255 assets (15 per category)...');

  let seq = 1;
  for (const cat of categories) {
    for (let i = 1; i <= 15; i++) {
      const code = genAssetCode(cat, seq);
      const statusId = rand([1, 1, 1, 2, 3, 4]);

      const asset = {
        asset_code: code,
        name: `${cat.name}-${String(seq).padStart(4, '0')}`,
        category_id: cat.id,
        status_id: statusId
      };

      // 调用分类专属构建函数
      switch (cat.id) {
        case 1:  buildPhysical(asset, seq); break;
        case 2:  buildCloud(asset, seq); break;
        case 3:  buildVirtual(asset, seq); break;
        case 4:  buildNetwork(asset, seq); break;
        case 5:  buildLB(asset, seq); break;
        case 6:  buildCDN(asset, seq); break;
        case 7:  buildDNS(asset, seq); break;
        case 8:  buildStorage(asset, seq); break;
        case 9:  buildOSS(asset, seq); break;
        case 10: buildSoftware(asset, seq); break;
        case 11: buildDatabase(asset, seq); break;
        case 12: buildMiddleware(asset, seq); break;
        case 13: buildDomain(asset, seq); break;
        case 14: buildCert(asset, seq); break;
        case 15: buildSecurity(asset, seq); break;
        case 16: buildFacility(asset, seq); break;
        case 17: buildTerminal(asset, seq); break;
      }

      try {
        const result = await createAsset(token, asset);
        if (result.success) {
          console.log(`Created ${code} (${cat.name})`);
        } else {
          console.log(`Failed ${code}: ${result.error}`);
        }
      } catch (e) {
        console.log(`Error ${code}: ${e.message}`);
      }

      seq++;
    }
  }
  console.log(`\nDone! Total assets created: ${seq - 1}`);
}

main().catch(console.error);
