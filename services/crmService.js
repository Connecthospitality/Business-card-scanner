const axios = require('axios');
const logger = require('./securityService').logger;

// CRM Service for pushing contacts to HubSpot, Salesforce, Zoho, or custom webhook
class CRMService {
    constructor() {
        // In production, read these from .env
        this.hubspotToken = process.env.HUBSPOT_TOKEN || '';
        this.salesforceToken = process.env.SALESFORCE_TOKEN || '';
        this.zohoToken = process.env.ZOHO_TOKEN || '';
        this.webhookUrl = process.env.CRM_WEBHOOK_URL || '';
    }

    // Format contact for HubSpot
    formatForHubSpot(contact) {
        return {
            properties: {
                firstname: contact.name ? contact.name.split(' ')[0] : '',
                lastname: contact.name ? contact.name.split(' ').slice(1).join(' ') : '',
                email: contact.email,
                phone: contact.phone,
                website: contact.website,
                company: contact.company,
                jobtitle: contact.title,
                // Note: HubSpot custom properties would need to be created
            }
        };
    }

    // Format contact for Salesforce (simplified)
    formatForSalesforce(contact) {
        return {
            FirstName: contact.name ? contact.name.split(' ')[0] : '',
            LastName: contact.name ? contact.name.split(' ').slice(1).join(' ') : '',
            Email: contact.email,
            Phone: contact.phone,
            Website: contact.website,
            Company: contact.company,
            Title: contact.title
        };
    }

    // Format contact for Zoho (simplified)
    formatForZoho(contact) {
        return {
            First_Name: contact.name ? contact.name.split(' ')[0] : '',
            Last_Name: contact.name ? contact.name.split(' ').slice(1).join(' ') : '',
            Email: contact.email,
            Phone: contact.phone,
            Website: contact.website,
            Company: contact.company,
            Title: contact.title
        };
    }

    // Send contact to HubSpot
    async sendToHubSpot(contact) {
        if (!this.hubspotToken) {
            throw new Error('HubSpot token not configured');
        }
        const data = this.formatForHubSpot(contact);
        const response = await axios.post(
            'https://api.hubapi.com/crm/v3/objects/contacts',
            data,
            {
                headers: {
                    'Authorization': `Bearer ${this.hubspotToken}`,
                    'Content-Type': 'application/json'
                }
            }
        );
        return response.data;
    }

    // Send contact to Salesforce
    async sendToSalesforce(contact) {
        if (!this.salesforceToken) {
            throw new Error('Salesforce token not configured');
        }
        const data = this.formatForSalesforce(contact);
        const response = await axios.post(
            'https://yourInstance.salesforce.com/services/data/v55.0/sobjects/Contact/',
            data,
            {
                headers: {
                    'Authorization': `Bearer ${this.salesforceToken}`,
                    'Content-Type': 'application/json'
                }
            }
        );
        return response.data;
    }

    // Send contact to Zoho
    async sendToZoho(contact) {
        if (!this.zohoToken) {
            throw new Error('Zoho token not configured');
        }
        const data = this.formatForZoho(contact);
        const response = await axios.post(
            'https://www.zohoapis.com/crm/v2/Contacts',
            { data: [data] },
            {
                headers: {
                    'Authorization': `Zoho-oauthtoken ${this.zohoToken}`,
                    'Content-Type': 'application/json'
                }
            }
        );
        return response.data;
    }

    // Send contact to custom webhook
    async sendToWebhook(contact) {
        if (!this.webhookUrl) {
            throw new Error('Webhook URL not configured');
        }
        const response = await axios.post(this.webhookUrl, contact, {
            headers: { 'Content-Type': 'application/json' }
        });
        return response.data;
    }

    // Dispatch to all configured CRMs
    async dispatch(contact, options = {}) {
        const results = {};
        const errors = {};

        // HubSpot
        if (this.hubspotToken && (options.hubspot !== false)) {
            try {
                results.hubspot = await this.sendToHubSpot(contact);
            } catch (err) {
                errors.hubspot = err.message;
                logger.error('HubSpot dispatch error:', err);
            }
        }

        // Salesforce
        if (this.salesforceToken && (options.salesforce !== false)) {
            try {
                results.salesforce = await this.sendToSalesforce(contact);
            } catch (err) {
                errors.salesforce = err.message;
                logger.error('Salesforce dispatch error:', err);
            }
        }

        // Zoho
        if (this.zohoToken && (options.zoho !== false)) {
            try {
                results.zoho = await this.sendToZoho(contact);
            } catch (err) {
                errors.zoho = err.message;
                logger.error('Zoho dispatch error:', err);
            }
        }

        // Custom webhook
        if (this.webhookUrl && (options.webhook !== false)) {
            try {
                results.webhook = await this.sendToWebhook(contact);
            } catch (err) {
                errors.webhook = err.message;
                logger.error('Webhook dispatch error:', err);
            }
        }

        return { results, errors };
    }
}

module.exports = new CRMService();