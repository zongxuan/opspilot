    async function handleAssetSubmit(event) {
      event.preventDefault();
      const id = document.getElementById('formId').value;
      const method = id ? 'PUT' : 'POST';
      const url = id ? `${API_BASE}/assets/${id}` : `${API_BASE}/assets`;
      const categoryId = parseInt(document.getElementById('formCategory').value) || 1;
      
      // Helper to get field value or null
      const f = (id) => {
        const el = document.getElementById(id);
        return el ? (el.value || null) : null;
      };
      const n = (id) => {
        const el = document.getElementById(id);
        return el ? (parseFloat(el.value) || 0) : 0;
      };
      
      // Build body with all possible fields
      const body = {
        asset_code: f('formAssetCode'),
        name: f('formName'),
        category_id: categoryId,
        status_id: parseInt(f('formStatus')) || 1,
        
        // Common fields
        hostname: f('formHostname'),
        primary_ip: f('formPrimaryIp'),
        server_role: f('formServerRole'),
        environment: f('formEnvironment'),
        
        // Physical & Hardware fields
        model: f('formModel'),
        manufacturer: f('formManufacturer'),
        serial_number: f('formSerialNumber'),
        cpu_model: f('formCpuModel'),
        cpu: n('formCpu'),
        memory: n('formMemory'),
        disk_info: f('formDiskInfo'),
        gpu_info: f('formGpuInfo'),
        power_supply: n('formPowerSupply'),
        cabinet_location: f('formCabinetLocation'),
        idc_location: f('formIdcLocation'),
        management_ip: f('formManagementIp'),
        management_interface: f('formManagementInterface'),
        management_url: f('formManagementUrl'),
        
        // Cloud fields
        cloud_provider: f('formCloudProvider'),
        region_id: f('formRegionId'),
        zone_id: f('formZoneId'),
        instance_id: f('formInstanceId'),
        instance_type: f('formInstanceType'),
        os_name: f('formOsName'),
        image_id: f('formImageId'),
        vpc_id: f('formVpcId'),
        vswitch_id: f('formVswitchId'),
        private_ip: f('formPrivateIp'),
        public_ip: f('formPublicIp'),
        bandwidth: n('formBandwidth'),
        internet_charge_type: f('formInternetChargeType'),
        instance_charge_type: f('formInstanceChargeType'),
        network_type: f('formNetworkType'),
        security_groups: f('formSecurityGroups'),
        creation_time: f('formCreationTime') ? f('formCreationTime') + ':00Z' : null,
        expired_time: f('formExpiredTime') ? f('formExpiredTime') + ':00Z' : null,
        
        // Virtual machine fields
        host_server: f('formHostServer'),
        virtual_platform: f('formVirtualPlatform'),
        vm_spec: f('formVmSpec'),
        system_disk: n('formSystemDisk'),
        data_disk: n('formDataDisk'),
        host_ip: f('formHostIp'),
        resource_pool: f('formResourcePool'),
        
        // Network device fields
        network_device_type: f('formNetworkType'),
        port_count: f('formPortCount'),
        firmware_version: f('formFirmwareVersion'),
        management_vlan: f('formManagementVlan'),
        power_info: f('formPowerInfo'),
        
        // Load balancer fields
        lb_type: f('formLbType'),
        lb_spec: f('formLbSpec'),
        lb_protocol: f('formLbProtocol'),
        port: n('formPort'),
        backend_port: n('formBackendPort'),
        backend_servers: f('formBackendServers'),
        
        // Storage device fields
        storage_type: f('formStorageType'),
        total_capacity: n('formTotalCapacity'),
        used_capacity: n('formUsedCapacity'),
        raid_config: f('formRaidConfig'),
        disk_type: f('formDiskType'),
        
        // Security device fields
        security_type: f('formSecurityType'),
        throughput: n('formThroughput'),
        
        // Facility fields
        facility_type: f('formFacilityType'),
        power_capacity: n('formPowerCapacity'),
        install_location: f('formInstallLocation'),
        
        // Terminal fields
        terminal_type: f('formTerminalType'),
        mac_address: f('formMacAddress'),
        department: f('formDepartment'),
        location: f('formLocation'),
        
        // Software fields
        software_type: f('formSoftwareType'),
        software_name: f('formSoftwareName'),
        software_version: f('formSoftwareVersion'),
        license_type: f('formLicenseType'),
        license_count: n('formLicenseCount'),
        used_count: n('formUsedCount'),
        expiry_date: f('formExpiryDate'),
        
        // Financial & Personnel fields
        purchase_date: f('formPurchaseDate') || null,
        warranty_expiry: f('formWarrantyExpiry') || null,
        purchase_price: n('formPurchasePrice'),
        supplier: f('formSupplier'),
        supplier_contact: f('formSupplierContact'),
        assignee: f('formAssignee'),
        assignee_contact: f('formAssigneeContact'),
        remarks: f('formRemarks')
      };
      
      try {
        const res = await fetchWithCsrf(url, {
          method,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body)
        });
        const data = await res.json();
        if (data.success) {
          closeModal();
          loadAssets(assetCurrentPage);
          loadStats();
        } else {
          alert('保存失败: ' + data.error);
        }
      } catch (err) {
        alert('请求失败: ' + err.message);
      }
    }
    
    async function deleteAsset(id, code) {
      if (!confirm(`确定删除资产 ${code} 吗？此操作不可恢复。`)) return;
      try {
        const res = await fetchWithCsrf(`${API_BASE}/assets/${id}`, { method: 'DELETE' });
        const data = await res.json();
        if (data.success) {
          loadAssets(assetCurrentPage);
          loadStats();
        } else {
          alert('删除失败: ' + data.error);
        }
      } catch (err) {
        alert('请求失败: ' + err.message);
      }
    }
    
    async function exportAssets() {
      try {
        const res = await fetch(`${API_BASE}/assets/export/all`);
        const data = await res.json();
        if (data.success) {
          const blob = new Blob([JSON.stringify(data.data, null, 2)], { type: 'application/json' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `assets-export-${new Date().toISOString().slice(0,10)}.json`;
          a.click();
          URL.revokeObjectURL(url);
        }
      } catch (err) {
        alert('导出失败: ' + err.message);
      }
    }
    
